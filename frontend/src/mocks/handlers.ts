import { http, HttpResponse } from 'msw';
import type { FileDetail } from '../lib/api/types';
import { thumbSvg } from './fixtures';
import {
  addDeadLetter,
  clearSimulation,
  createFileForUpload,
  createTokens,
  decodeMockToken,
  findUserByEmail,
  getDb,
  listFilesFor,
  persistUser,
  simulateFile,
  summarize,
  usageFor,
  userFromRequest,
  type MockUser,
} from './state';

const MAX_FILE_BYTES = 52_428_800;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'application/pdf']);

function problem(status: number, code: string, detail: string, extra: Record<string, unknown> = {}) {
  return HttpResponse.json(
    { type: 'about:blank', title: code, status, detail, code, requestId: `mock-${Date.now()}`, ...extra },
    { status },
  );
}

function unauthorized() {
  return problem(401, 'UNAUTHORIZED', 'Authentication required');
}

function forbidden() {
  return problem(403, 'FORBIDDEN', 'You do not have access to this resource');
}

function ownedFile(id: string, user: MockUser): FileDetail | undefined {
  const db = getDb();
  const file = db.files.get(id);
  if (!file || db.owners.get(id) !== user.id || file.status === 'deleted') return undefined;
  return file;
}

async function sniffMime(blob: Blob): Promise<string | null> {
  const head = new Uint8Array(await blob.slice(0, 4100).arrayBuffer());
  const bytes = (...expected: number[]) => expected.every((value, index) => head[index] === value);
  if (bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (bytes(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (bytes(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  const ascii = (start: number, end: number) => String.fromCharCode(...head.subarray(start, end));
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 12) === 'ftypavif' || ascii(4, 12) === 'ftypavis') return 'image/avif';
  return null;
}

function parseVariant(variant: string, file: FileDetail) {
  if (variant === 'original') {
    return {
      mime: file.detectedMime,
      sizeBytes: file.sizeBytes,
      filename: file.originalName,
    };
  }
  const [kind, variantName = 'default'] = variant.split(':');
  const artifact = file.artifacts.find((candidate) => candidate.kind === kind && candidate.variant === variantName);
  if (!artifact) return null;
  return { mime: artifact.mime, sizeBytes: artifact.sizeBytes, filename: `${kind}-${variantName}` };
}

export const handlers = [
  http.post('*/v1/auth/register', async ({ request }) => {
    const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
    if (!body?.email || !body.password) return problem(400, 'VALIDATION_ERROR', 'Email and password are required');
    if (body.password.length < 8) return problem(400, 'VALIDATION_ERROR', 'Password must be at least 8 characters');
    const normalizedEmail = body.email.trim().toLowerCase();
    if (findUserByEmail(normalizedEmail)) return problem(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    const user: MockUser = {
      id: `user-${Date.now()}`,
      email: normalizedEmail,
      password: body.password,
      role: 'user',
      quotaBytes: 1_073_741_824,
    };
    getDb().users.set(user.id, user);
    persistUser(user);
    return HttpResponse.json(createTokens(user), { status: 201 });
  }),

  http.post('*/v1/auth/login', async ({ request }) => {
    const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;
    const email = body?.email ? body.email.trim().toLowerCase() : '';
    const user = email ? findUserByEmail(email) : undefined;
    if (!user || !body?.password || user.password !== body.password) {
      return problem(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }
    return HttpResponse.json(createTokens(user));
  }),

  http.post('*/v1/auth/refresh', async ({ request }) => {
    const body = (await request.json().catch(() => null)) as { refreshToken?: string } | null;
    const payload = body?.refreshToken ? decodeMockToken(body.refreshToken) : null;
    const user = payload?.sub ? getDb().users.get(payload.sub) : undefined;
    if (!payload || payload.typ !== 'refresh' || !user) {
      return problem(401, 'UNAUTHORIZED', 'Invalid or expired refresh token');
    }
    return HttpResponse.json(createTokens(user));
  }),

  http.get('*/v1/me/usage', ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    return HttpResponse.json(usageFor(user));
  }),

  http.get('*/v1/files', ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const url = new URL(request.url);
    return HttpResponse.json(
      listFilesFor(user, {
        limit: Number(url.searchParams.get('limit') ?? 24),
        cursor: url.searchParams.get('cursor'),
        status: url.searchParams.get('status'),
      }),
    );
  }),

  http.post('*/v1/files', async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const url = new URL(request.url);
    const idempotencyKey = request.headers.get('idempotency-key');

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return problem(400, 'INVALID_MULTIPART', 'Expected a multipart/form-data request');
    }

    const blob = form.get('file');
    if (!blob || typeof (blob as Blob).arrayBuffer !== 'function') {
      return problem(400, 'NO_FILE', 'Expected a multipart file part');
    }
    const upload = blob as File;
    const name = upload.name || 'upload.bin';
    const size = upload.size;
    const declared = (upload.type || '').toLowerCase();

    if (size === 0) return problem(400, 'EMPTY_FILE', 'Uploaded file is empty');
    if (size > MAX_FILE_BYTES) return problem(413, 'FILE_TOO_LARGE', 'File exceeds the maximum size');
    if (idempotencyKey) {
      const existing = getDb().idempotency.get(`${user.id}:${idempotencyKey}`);
      if (existing) {
        if (existing.name !== name) {
          return problem(409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was reused with a different request');
        }
        const file = getDb().files.get(existing.fileId);
        if (file) {
          return HttpResponse.json(
            { id: file.id, status: file.status },
            { status: 202, headers: { Location: `/v1/files/${file.id}`, 'Idempotency-Replayed': 'true' } },
          );
        }
      }
    }

    const detected = await sniffMime(upload);
    if (!detected) return problem(415, 'UNSUPPORTED_MEDIA_TYPE', 'Could not detect a supported file type');
    if (!ALLOWED.has(detected)) return problem(415, 'UNSUPPORTED_MEDIA_TYPE', 'This type is not allowed');
    if (declared && declared !== 'application/octet-stream' && declared !== detected) {
      return problem(422, 'TYPE_MISMATCH', 'Declared type does not match detected type');
    }

    const usage = usageFor(user);
    if (size > usage.remainingBytes) {
      return problem(403, 'QUOTA_EXCEEDED', 'Storage quota exceeded', { remainingBytes: usage.remainingBytes });
    }

    const callbackUrl = url.searchParams.get('callbackUrl') ?? (form.get('callbackUrl') as string | null) ?? undefined;
    const file = createFileForUpload(user.id, { name, mime: detected, size, callbackUrl: callbackUrl ?? undefined });

    if (idempotencyKey) {
      getDb().idempotency.set(`${user.id}:${idempotencyKey}`, { fileId: file.id, ownerId: user.id, name });
    }

    return HttpResponse.json(
      {
        id: file.id,
        status: 'pending',
        ...(callbackUrl ? { webhookSecret: `whsec_mock_${file.id.replaceAll('-', '').slice(0, 20)}` } : {}),
      },
      { status: 202, headers: { Location: `/v1/files/${file.id}` } },
    );
  }),

  http.get('*/v1/files/:id', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const file = ownedFile(String(params.id), user);
    if (!file) return problem(404, 'FILE_NOT_FOUND', 'File not found');
    return HttpResponse.json(file);
  }),

  http.delete('*/v1/files/:id', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const file = ownedFile(String(params.id), user);
    if (!file) return problem(404, 'FILE_NOT_FOUND', 'File not found');
    file.status = 'deleted';
    clearSimulation(file.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.post('*/v1/files/:id/reprocess', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const file = ownedFile(String(params.id), user);
    if (!file) return problem(404, 'FILE_NOT_FOUND', 'File not found');
    let enqueued = 0;
    for (const job of file.jobs) {
      if (job.status === 'failed') {
        job.status = 'pending';
        job.errorCode = null;
        job.errorMessage = null;
        job.startedAt = null;
        job.finishedAt = null;
        job.attempts = 0;
        enqueued += 1;
      }
    }
    if (enqueued > 0) {
      file.status = 'processing';
      file.partial = false;
      file.processedAt = null;
      simulateFile(file.id);
    }
    return HttpResponse.json({ id: file.id, status: file.status, enqueued }, { status: 202 });
  }),

  http.get('*/v1/files/:id/download-url', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const file = ownedFile(String(params.id), user);
    if (!file) return problem(404, 'FILE_NOT_FOUND', 'File not found');
    const url = new URL(request.url);
    const variant = url.searchParams.get('variant') ?? 'original';
    const resolved = parseVariant(variant, file);
    if (!resolved) return problem(404, 'ARTIFACT_NOT_FOUND', 'Requested artifact does not exist');
    const expiresIn = Math.min(Math.max(Number(url.searchParams.get('expiresIn') ?? 300), 1), 3600);
    return HttpResponse.json({
      url: `/mock/assets/${file.id}/${encodeURIComponent(variant)}?token=mock`,
      expiresIn,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      mime: resolved.mime,
      sizeBytes: resolved.sizeBytes,
      filename: resolved.filename,
      contentDisposition: `attachment; filename="${resolved.filename}"`,
    });
  }),

  http.get('*/mock/assets/:fileId/:variant', ({ params }) => {
    const id = String(params.fileId);
    const variant = decodeURIComponent(String(params.variant));
    const file = getDb().files.get(id);
    const label = file?.originalName ?? 'Mock file';
    const mime = file?.detectedMime ?? 'image/png';
    return new HttpResponse(thumbSvg(label, variant, mime), {
      headers: {
        'content-type': 'image/svg+xml',
        'content-disposition': `attachment; filename="${encodeURIComponent(label)}"`,
        'cache-control': 'no-store',
      },
    });
  }),

  http.get('*/v1/webhooks', ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const items = [...getDb().endpoints.values()]
      .filter((endpoint) => endpoint.ownerId === user.id)
      .map(({ secret: _secret, ownerId: _ownerId, ...endpoint }) => endpoint);
    return HttpResponse.json({ items });
  }),

  http.post('*/v1/webhooks', async ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const body = (await request.json().catch(() => null)) as { url?: string; events?: string[] } | null;
    if (!body?.url) return problem(400, 'VALIDATION_ERROR', 'A URL is required');
    let parsed: URL;
    try {
      parsed = new URL(body.url);
    } catch {
      return problem(400, 'WEBHOOK_URL_INVALID', 'Webhook URL is not a valid absolute URL');
    }
    if (parsed.protocol !== 'https:') return problem(400, 'WEBHOOK_URL_INSECURE', 'Webhook URLs must use https');
    if (parsed.username || parsed.password) {
      return problem(400, 'WEBHOOK_URL_INVALID', 'Webhook URLs must not contain credentials');
    }
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|::1|\[::1\])/i.test(parsed.hostname)) {
      return problem(400, 'WEBHOOK_URL_BLOCKED', 'Webhook URL resolves to a private or reserved address');
    }
    const endpoint = {
      id: `wh-${Date.now()}`,
      ownerId: user.id,
      url: parsed.toString(),
      secret: `whsec_mock_${Math.random().toString(36).slice(2, 18)}`,
      events: body.events?.length ? body.events : ['file.processed', 'file.failed'],
      isActive: true,
      consecutiveFailures: 0,
      createdAt: new Date().toISOString(),
    };
    getDb().endpoints.set(endpoint.id, endpoint);
    return HttpResponse.json(
      { id: endpoint.id, url: endpoint.url, events: endpoint.events, isActive: true, consecutiveFailures: 0, createdAt: endpoint.createdAt, secret: endpoint.secret },
      { status: 201 },
    );
  }),

  http.delete('*/v1/webhooks/:id', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const endpoint = getDb().endpoints.get(String(params.id));
    if (!endpoint || endpoint.ownerId !== user.id) return problem(404, 'WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');
    getDb().endpoints.delete(endpoint.id);
    getDb().deliveries = getDb().deliveries.filter((delivery) => delivery.endpointId !== endpoint.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('*/v1/webhooks/:id/deliveries', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const endpoint = getDb().endpoints.get(String(params.id));
    if (!endpoint || endpoint.ownerId !== user.id) return problem(404, 'WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');
    const items = getDb()
      .deliveries.filter((delivery) => delivery.endpointId === endpoint.id)
      .map(({ endpointId: _endpointId, ...delivery }) => delivery);
    return HttpResponse.json({ items });
  }),

  http.post('*/v1/webhooks/:id/test', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const endpoint = getDb().endpoints.get(String(params.id));
    if (!endpoint || endpoint.ownerId !== user.id) return problem(404, 'WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');
    const eventId = `evt-${Date.now()}`;
    const deliveryId = `del-${Date.now()}`;
    getDb().deliveries.unshift({
      id: deliveryId,
      endpointId: endpoint.id,
      eventId,
      attempt: 1,
      status: 'success',
      statusCode: 200,
      durationMs: 84,
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      responseBody: 'ok',
    });
    return HttpResponse.json({ eventId, deliveryId, status: 'pending' }, { status: 202 });
  }),

  http.post('*/v1/webhooks/:id/deliveries/:deliveryId/redeliver', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    const endpoint = getDb().endpoints.get(String(params.id));
    if (!endpoint || endpoint.ownerId !== user.id) return problem(404, 'WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');
    const delivery = getDb().deliveries.find(
      (candidate) => candidate.id === String(params.deliveryId) && candidate.endpointId === endpoint.id,
    );
    if (!delivery) return problem(404, 'DELIVERY_NOT_FOUND', 'Delivery not found');
    delivery.attempt += 1;
    delivery.status = 'success';
    delivery.statusCode = 200;
    delivery.updatedAt = new Date().toISOString();
    return HttpResponse.json({ id: delivery.id, status: 'pending', attempt: delivery.attempt }, { status: 202 });
  }),

  http.get('*/v1/admin/stats', ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    if (user.role !== 'admin') return forbidden();
    const files = [...getDb().files.values()];
    const jobs = files.flatMap((file) => file.jobs);
    const queues = ['image', 'pdf', 'scan', 'webhook', 'maintenance'].map((name) => ({
      name,
      counts: {
        waiting: name === 'webhook' || name === 'maintenance' ? 0 : jobs.filter((job) => job.status === 'pending').length,
        active: name === 'webhook' || name === 'maintenance' ? 0 : jobs.filter((job) => job.status === 'processing').length,
        failed: 0,
      },
    }));
    return HttpResponse.json({
      files: ['pending', 'processing', 'done', 'failed', 'rejected'].map((status) => ({
        status,
        count: files.filter((file) => file.status === status).length,
      })),
      jobs: ['pending', 'processing', 'done', 'failed'].map((status) => ({
        status,
        count: jobs.filter((job) => job.status === status).length,
      })),
      deadLetters: getDb().deadLetters.length,
      queues,
    });
  }),

  http.get('*/v1/admin/dead-letters', ({ request }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    if (user.role !== 'admin') return forbidden();
    return HttpResponse.json({
      items: getDb().deadLetters.map(({ ownerId: _ownerId, ...letter }) => letter),
    });
  }),

  http.post('*/v1/admin/jobs/:id/retry', ({ request, params }) => {
    const user = userFromRequest(request);
    if (!user) return unauthorized();
    if (user.role !== 'admin') return forbidden();
    const jobId = String(params.id);
    for (const file of getDb().files.values()) {
      const job = file.jobs.find((candidate) => candidate.id === jobId);
      if (!job) continue;
      job.status = 'pending';
      job.errorCode = null;
      job.errorMessage = null;
      job.attempts = 0;
      job.startedAt = null;
      job.finishedAt = null;
      file.status = 'processing';
      file.partial = false;
      file.processedAt = null;
      simulateFile(file.id);
      return HttpResponse.json({ id: job.id, status: 'pending', task: job.task }, { status: 202 });
    }
    return problem(404, 'JOB_NOT_FOUND', 'Job not found');
  }),

  http.get('*/health/ready', () =>
    HttpResponse.json({ status: 'ok', checks: { database: true, redis: true, storage: true } }),
  ),
];

export function seedDeadLetterForTests(file: FileDetail): void {
  const job = file.jobs[0];
  if (job) addDeadLetter(file, job);
}

export { summarize };
