import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness, type RegisteredUser } from '../helpers/harness';
import { pngBuffer } from '../helpers/multipart';
import { runSweep } from '../../src/modules/jobs/sweeper';
import { startWebhookReceiver, type WebhookReceiver } from '../helpers/webhook-receiver';
import { verifyWebhookSignature } from '../../src/modules/webhooks/signer';
import { waitFor } from '../helpers/wait';

let harness: Harness;
let primaryUser: RegisteredUser;
let secondUser: RegisteredUser;
let flushedFileId: string;
let stuckFileId: string;

beforeAll(async () => {
  harness = await createHarness({ startWorkers: false });

  primaryUser = await harness.registerUser();
  const flushedUpload = await harness.upload(primaryUser.token, await pngBuffer(80));
  expect(flushedUpload.statusCode).toBe(202);
  flushedFileId = flushedUpload.body.id;

  // Simulate a Redis flush / loss: the jobs exist only in Postgres now.
  await harness.app.redis.flushall();

  const secondAccount = await harness.registerUser();
  const stuckUpload = await harness.upload(secondAccount.token, await pngBuffer(81));
  expect(stuckUpload.statusCode).toBe(202);
  stuckFileId = stuckUpload.body.id;
  secondUser = secondAccount;
  await harness.app.db
    .updateTable('processing_jobs')
    .set({ status: 'processing', started_at: new Date(Date.now() - 120_000) })
    .where('file_id', '=', stuckFileId)
    .execute();
}, 240_000);

afterAll(async () => {
  await harness?.close();
});

describe('self-healing', () => {
  it('rebuilds the queue from Postgres after a Redis flush and recovers stuck jobs', async () => {
    harness.startWorkers();

    const sweep = () =>
      runSweep({
        db: harness.app.db,
        storage: harness.app.storage,
        config: harness.config,
        queues: harness.app.queues,
      });

    const first = await sweep();
    expect(first.recoveredStuck).toBeGreaterThanOrEqual(1);
    expect(first.requeuedPending).toBeGreaterThanOrEqual(1);

    // The sweeper is a repeating maintenance job in production; run it a few
    // times while waiting so transient enqueue races heal themselves.
    const timer = setInterval(() => {
      void sweep().catch(() => undefined);
    }, 500);

    try {
      const flushed = await harness.waitForFile(primaryUser.token, flushedFileId, (file) => file.status === 'done');
      expect(flushed.partial).toBe(false);

      const stuck = await harness.waitForFile(secondUser.token, stuckFileId, (file) => file.status === 'done');
      expect(stuck.partial).toBe(false);
    } finally {
      clearInterval(timer);
    }
  }, 90_000);
});

describe('webhook delivery', () => {
  it('retries with backoff until the receiver succeeds', async () => {
    const receiver: WebhookReceiver = await startWebhookReceiver({ failFirst: 2, failureStatus: 500 });
    try {
      const upload = await harness.upload(primaryUser.token, await pngBuffer(82), {
        filename: 'webhook.png',
        query: `?callbackUrl=${encodeURIComponent(receiver.url)}`,
      });
      expect(upload.statusCode).toBe(202);
      const secret = (upload.body as { webhookSecret: string }).webhookSecret;
      expect(secret).toBeTruthy();

      await waitFor(() => Promise.resolve(receiver.requests.length), (count) => count >= 3, {
        timeoutMs: 30_000,
        description: 'three webhook attempts',
      });

      const delivery = await waitFor(
        async () =>
          harness.app.db
            .selectFrom('webhook_deliveries')
            .selectAll()
            .where('endpoint_id', 'is', null)
            .orderBy('created_at', 'desc')
            .limit(1)
            .executeTakeFirst(),
        (row) => row?.status === 'success',
        { timeoutMs: 30_000, description: 'webhook delivery success' },
      );

      expect(delivery).toBeTruthy();
      expect(delivery!.attempt).toBe(3);
      expect(delivery!.status_code).toBe(200);

      const lastRequest = receiver.requests[receiver.requests.length - 1]!;
      expect(
        verifyWebhookSignature(secret, String(lastRequest.headers['x-signature']), lastRequest.body),
      ).toBe(true);
      expect(JSON.parse(lastRequest.body).type).toBe('file.processed');
    } finally {
      await receiver.close();
    }
  }, 90_000);

  it('reports file.failed when a task fails permanently and records a dead letter', async () => {
    const fullPng = await pngBuffer(83);
    const corrupt = fullPng.subarray(0, 64);
    const receiver = await startWebhookReceiver();
    try {
      const upload = await harness.upload(primaryUser.token, corrupt, {
        filename: 'corrupt.png',
        query: `?callbackUrl=${encodeURIComponent(receiver.url)}`,
      });
      expect(upload.statusCode).toBe(202);

      const file = await harness.waitForFile(primaryUser.token, upload.body.id, (candidate) => candidate.status === 'failed');
      expect(file.partial).toBe(true);
      expect(file.jobs.some((job) => job.status === 'failed')).toBe(true);

      const deadLetter = await harness.app.db
        .selectFrom('dead_letters')
        .selectAll()
        .where('file_id', '=', upload.body.id)
        .executeTakeFirst();
      expect(deadLetter).toBeTruthy();

      const received = await waitFor(
        () => Promise.resolve(receiver.requests),
        (requests) => requests.some((request) => JSON.parse(request.body).type === 'file.failed'),
        { timeoutMs: 20_000, description: 'file.failed webhook' },
      );
      const failedEvent = received.find((request) => JSON.parse(request.body).type === 'file.failed');
      expect(failedEvent).toBeTruthy();
      expect(JSON.parse(failedEvent!.body).data.status).toBe('failed');
    } finally {
      await receiver.close();
    }
  }, 90_000);
});

describe('admin surface', () => {
  it('restricts dead-letter inspection to admins and lists the dead letter', async () => {
    const userResponse = await harness.app.inject({
      method: 'GET',
      url: '/v1/admin/dead-letters',
      headers: { authorization: `Bearer ${primaryUser.token}` },
    });
    expect(userResponse.statusCode).toBe(403);

    await harness.app.db.updateTable('users').set({ role: 'admin' }).where('id', '=', primaryUser.id).execute();
    const login = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: primaryUser.email, password: primaryUser.password },
    });
    const adminToken = (login.json() as { accessToken: string }).accessToken;

    const adminResponse = await harness.app.inject({
      method: 'GET',
      url: '/v1/admin/dead-letters',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(adminResponse.statusCode).toBe(200);
    const body = adminResponse.json() as { items: Array<{ task: string }> };
    expect(body.items.length).toBeGreaterThanOrEqual(1);
    expect(body.items.some((item) => item.task === 'inspect' || item.task === 'thumbnail' || item.task === 'compress')).toBe(
      true,
    );
  }, 60_000);
});
