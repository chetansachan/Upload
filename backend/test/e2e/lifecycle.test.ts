import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHarness, type Harness, type RegisteredUser } from '../helpers/harness';
import { pngBuffer } from '../helpers/multipart';
import { makePdf } from '../helpers/pdf';
import { startWebhookReceiver, type WebhookReceiver } from '../helpers/webhook-receiver';
import { verifyWebhookSignature } from '../../src/modules/webhooks/signer';
import { waitFor } from '../helpers/wait';

const execFileAsync = promisify(execFile);

async function hasPoppler(): Promise<boolean> {
  try {
    await execFileAsync('pdfinfo', ['-v']);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

let harness: Harness;
let user: RegisteredUser;
let receiver: WebhookReceiver;
let popplerAvailable = false;

beforeAll(async () => {
  harness = await createHarness();
  user = await harness.registerUser();
  receiver = await startWebhookReceiver();
  popplerAvailable = await hasPoppler();
}, 240_000);

afterAll(async () => {
  await receiver?.close();
  await harness?.close();
});

describe('end-to-end lifecycle', () => {
  it('processes an image, delivers a signed webhook, and serves the download', async () => {
    const png = await pngBuffer(42);
    const upload = await harness.upload(user.token, png, {
      filename: 'e2e.png',
      query: `?callbackUrl=${encodeURIComponent(receiver.url)}`,
    });

    expect(upload.statusCode).toBe(202);
    const webhookSecret = (upload.body as { webhookSecret?: string }).webhookSecret;
    expect(typeof webhookSecret).toBe('string');

    const file = await harness.waitForFile(user.token, upload.body.id, (candidate) => candidate.status === 'done');
    expect(file.artifacts.length).toBeGreaterThanOrEqual(4);

    const received = await waitFor(
      () => Promise.resolve(receiver.requests),
      (requests) => requests.length > 0,
      { timeoutMs: 20_000, description: 'webhook delivery' },
    );
    const request = received[received.length - 1]!;
    expect(request.headers['x-event-id']).toBeTruthy();
    expect(
      verifyWebhookSignature(webhookSecret as string, String(request.headers['x-signature']), request.body),
    ).toBe(true);

    const payload = JSON.parse(request.body) as {
      type: string;
      data: { fileId: string; status: string; artifacts: Array<{ kind: string }> };
    };
    expect(payload.type).toBe('file.processed');
    expect(payload.data.fileId).toBe(upload.body.id);
    expect(payload.data.status).toBe('done');
    expect(payload.data.artifacts.map((artifact) => artifact.kind)).toContain('thumbnail');

    const urlResponse = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=thumbnail:w320`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    const download = await harness.app.inject({
      method: 'GET',
      url: new URL((urlResponse.json() as { url: string }).url).pathname,
    });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('image/webp');
    expect(download.rawPayload.length).toBeGreaterThan(0);
  });

  it('exposes an OpenAPI document that never leaks storage keys', async () => {
    const response = await harness.app.inject({ method: 'GET', url: '/docs/json' });
    expect(response.statusCode).toBe(200);

    const spec = response.json() as { paths: Record<string, unknown> };
    for (const path of ['/v1/files', '/v1/files/{id}', '/v1/files/{id}/download-url', '/v1/webhooks']) {
      expect(Object.keys(spec.paths)).toContain(path);
    }
    const serialized = JSON.stringify(spec.paths['/v1/files/{id}']);
    expect(serialized).not.toContain('storage_key');
    expect(serialized).not.toContain('storageKey');
  });

  it('reports liveness and readiness', async () => {
    const live = await harness.app.inject({ method: 'GET', url: '/health/live' });
    expect(live.statusCode).toBe(200);

    const ready = await harness.app.inject({ method: 'GET', url: '/health/ready' });
    expect(ready.statusCode).toBe(200);
    expect((ready.json() as { checks: Record<string, boolean> }).checks).toEqual({
      database: true,
      redis: true,
      storage: true,
    });

    const metrics = await harness.app.inject({ method: 'GET', url: '/metrics' });
    expect(metrics.statusCode).toBe(200);
    expect(metrics.body).toContain('file_uploads_total');
  });

  it('returns 400 for an invalid upload request', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/files',
      headers: {
        authorization: `Bearer ${user.token}`,
        'content-type': 'multipart/form-data; boundary=missing',
      },
      payload: Buffer.from('not a multipart body'),
    });
    expect([400, 415]).toContain(response.statusCode);
  });

  it.skipIf(!popplerAvailable)('processes a PDF into info, text and preview artifacts', async () => {
    const pdf = makePdf('Hello from the PDF pipeline');
    const upload = await harness.upload(user.token, pdf, {
      filename: 'report.pdf',
      contentType: 'application/pdf',
    });
    expect(upload.statusCode).toBe(202);

    const file = await harness.waitForFile(user.token, upload.body.id, (candidate) => candidate.status === 'done');
    expect(file.detectedMime).toBe('application/pdf');
    const kinds = file.artifacts.map((artifact) => artifact.kind).sort();
    expect(kinds).toEqual(['pdf_info', 'preview', 'text']);

    const info = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=pdf_info`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    const infoDownload = await harness.app.inject({
      method: 'GET',
      url: new URL((info.json() as { url: string }).url).pathname,
    });
    expect(infoDownload.statusCode).toBe(200);
    expect(JSON.parse(infoDownload.body).pages).toBe(1);

    const text = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=text`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    const textDownload = await harness.app.inject({
      method: 'GET',
      url: new URL((text.json() as { url: string }).url).pathname,
    });
    expect(textDownload.statusCode).toBe(200);
    expect(textDownload.body).toContain('Hello from the PDF pipeline');
  });

  it('rejects missing files and unknown routes with RFC 9457 problem details', async () => {
    const missing = await harness.app.inject({
      method: 'GET',
      url: '/v1/files/00000000-0000-7000-8000-000000000000',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.headers['content-type']).toContain('application/problem+json');
    expect((missing.json() as { code: string }).code).toBe('FILE_NOT_FOUND');

    const unknown = await harness.app.inject({ method: 'GET', url: '/v1/nope' });
    expect(unknown.statusCode).toBe(404);
  });
});
