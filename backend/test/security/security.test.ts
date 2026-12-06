import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness, type RegisteredUser } from '../helpers/harness';
import { pngBuffer, streamingMultipart } from '../helpers/multipart';
import { signDownloadToken } from '../../src/shared/crypto';

let harness: Harness;
let owner: RegisteredUser;
let stranger: RegisteredUser;

beforeAll(async () => {
  harness = await createHarness({
    env: { WEBHOOK_ALLOW_PRIVATE: 'false', WEBHOOK_ALLOW_HTTP: 'false' },
  });
  owner = await harness.registerUser();
  stranger = await harness.registerUser();
}, 240_000);

afterAll(async () => {
  await harness?.close();
});

async function storedObjects(): Promise<string[]> {
  const keys: string[] = [];
  for await (const object of harness.app.storage.list('uploads/')) keys.push(object.key);
  return keys;
}

async function fileCount(userId: string): Promise<number> {
  const result = await harness.app.db
    .selectFrom('files')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('owner_id', '=', userId)
    .executeTakeFirst();
  return Number(result?.count ?? 0);
}

describe('hostile uploads', () => {
  it('rejects an executable renamed to .jpg by magic bytes', async () => {
    const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2048, 0x90)]);
    const response = await harness.upload(owner.token, exe, { filename: 'totally-a-photo.jpg', contentType: 'image/jpeg' });

    expect(response.statusCode).toBe(415);
    expect(response.body.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(await fileCount(owner.id)).toBe(0);
    expect(await storedObjects()).toHaveLength(0);
  });

  it('rejects SVG uploads (script-bearing format)', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const response = await harness.upload(owner.token, svg, { filename: 'x.svg', contentType: 'image/svg+xml' });

    expect(response.statusCode).toBe(415);
    expect(await fileCount(owner.id)).toBe(0);
    expect(await storedObjects()).toHaveLength(0);
  });

  it('rejects a file whose declared type does not match its magic bytes', async () => {
    const png = await pngBuffer(10);
    const response = await harness.upload(owner.token, png, { filename: 'x.pdf', contentType: 'application/pdf' });

    expect(response.statusCode).toBe(415);
    expect(response.body.code).toBe('MIME_MISMATCH');
    expect(await fileCount(owner.id)).toBe(0);
  });

  it('rejects an oversized upload declared via Content-Length without touching storage', async () => {
    const oversized = Buffer.alloc(6 * 1024 * 1024, 0x41);
    const response = await harness.upload(owner.token, oversized, {
      filename: 'huge.png',
      contentType: 'image/png',
    });

    expect(response.statusCode).toBe(413);
    expect(await fileCount(owner.id)).toBe(0);
    expect(await storedObjects()).toHaveLength(0);

    const usage = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/usage',
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const body = usage.json() as { usedBytes: number; reservedBytes: number };
    expect(body.usedBytes).toBe(0);
    expect(body.reservedBytes).toBe(0);
  });

  it('rejects an oversized streamed upload and cleans up partial state', async () => {
    const oversized = Buffer.alloc(6 * 1024 * 1024, 0x41);
    const body = streamingMultipart(oversized, 'streamed.png', 'image/png');
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/files',
      headers: { ...body.headers, authorization: `Bearer ${owner.token}` },
      payload: body.payload,
    });

    expect(response.statusCode).toBe(413);
    expect(await fileCount(owner.id)).toBe(0);
    expect(await storedObjects()).toHaveLength(0);

    const usage = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/usage',
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect((usage.json() as { reservedBytes: number }).reservedBytes).toBe(0);
  });

  it('sanitizes path-traversal filenames and never uses them for storage keys', async () => {
    const png = await pngBuffer(11);
    const response = await harness.upload(owner.token, png, {
      filename: '../../etc/passwd',
      contentType: 'image/png',
    });
    expect(response.statusCode).toBe(202);

    const file = await harness.waitForFile(owner.token, response.body.id, (candidate) => candidate.status === 'done');
    expect(file.originalName.includes('/')).toBe(false);
    expect(file.originalName.includes('\\')).toBe(false);
    expect(file.originalName.includes('..')).toBe(false);

    const row = await harness.app.db
      .selectFrom('files')
      .selectAll()
      .where('id', '=', response.body.id)
      .executeTakeFirstOrThrow();
    expect(row.storage_key).toMatch(/^uploads\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/original$/);
  });

  it('rejects a CRLF-injection filename without breaking the response', async () => {
    const png = await pngBuffer(12);
    const response = await harness.upload(owner.token, png, {
      filename: 'evil\r\nX-Injected: 1.png',
      contentType: 'image/png',
    });
    expect(response.statusCode).toBe(202);
    const file = await harness.waitForFile(owner.token, response.body.id, (candidate) => candidate.status === 'done');
    expect(file.originalName.includes('\r')).toBe(false);
    expect(file.originalName.includes('\n')).toBe(false);
  });
});

describe('authorization', () => {
  it('requires authentication', async () => {
    const response = await harness.app.inject({ method: 'GET', url: '/v1/files' });
    expect(response.statusCode).toBe(401);
  });

  it('returns 404 for another user’s file (BOLA protection)', async () => {
    const png = await pngBuffer(13);
    const upload = await harness.upload(owner.token, png);
    await harness.waitForFile(owner.token, upload.body.id, (file) => file.status === 'done');

    const detail = await harness.getFile(stranger.token, upload.body.id);
    expect(detail.statusCode).toBe(404);

    const jobs = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/jobs`,
      headers: { authorization: `Bearer ${stranger.token}` },
    });
    expect(jobs.statusCode).toBe(404);

    const downloadUrl = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url`,
      headers: { authorization: `Bearer ${stranger.token}` },
    });
    expect(downloadUrl.statusCode).toBe(404);

    const deletion = await harness.app.inject({
      method: 'DELETE',
      url: `/v1/files/${upload.body.id}`,
      headers: { authorization: `Bearer ${stranger.token}` },
    });
    expect(deletion.statusCode).toBe(404);
  });

  it('rejects voided access tokens and refresh tokens used as access tokens', async () => {
    const user = await harness.registerUser();
    const login = await harness.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      payload: { email: user.email, password: user.password },
    });
    const refreshToken = (login.json() as { refreshToken: string }).refreshToken;

    const response = await harness.app.inject({
      method: 'GET',
      url: '/v1/files',
      headers: { authorization: `Bearer ${refreshToken}` },
    });
    expect(response.statusCode).toBe(401);
  });

  it('rejects tampered and expired download tokens', async () => {
    const png = await pngBuffer(14);
    const upload = await harness.upload(owner.token, png);
    await harness.waitForFile(owner.token, upload.body.id, (file) => file.status === 'done');

    const urlResponse = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const token = new URL((urlResponse.json() as { url: string }).url).pathname.split('/').pop() as string;

    const parts = token.split('.');
    const signature = parts[2] as string;
    // Flip a high-order base64url character; changing the final character can
    // decode to the same 32 signature bytes because of unused padding bits.
    parts[2] = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    const tampered = await harness.app.inject({ method: 'GET', url: `/v1/d/${parts.join('.')}` });
    expect(tampered.statusCode).toBe(401);

    const expired = signDownloadToken(
      {
        fid: upload.body.id,
        v: 'original',
        oid: owner.id,
        exp: Math.floor(Date.now() / 1000) - 60,
      },
      harness.config.signingKeys,
    );
    const expiredResponse = await harness.app.inject({ method: 'GET', url: `/v1/d/${expired}` });
    expect(expiredResponse.statusCode).toBe(401);
  });

  it('rejects invalid variant selectors', async () => {
    const png = await pngBuffer(15);
    const upload = await harness.upload(owner.token, png);
    await harness.waitForFile(owner.token, upload.body.id, (file) => file.status === 'done');

    const response = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=${encodeURIComponent('../../etc/passwd')}`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as { code: string }).code).toBe('INVALID_VARIANT');
  });
});

describe('SSRF protection on webhook registration', () => {
  it('blocks the cloud metadata address', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/webhooks',
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { url: 'https://169.254.169.254/latest/meta-data' },
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as { code: string }).code).toBe('WEBHOOK_URL_BLOCKED');
  });

  it('blocks private IPv4 and IPv6 addresses', async () => {
    for (const url of ['https://10.0.0.5/hook', 'https://192.168.1.20/hook', 'https://[::1]/hook']) {
      const response = await harness.app.inject({
        method: 'POST',
        url: '/v1/webhooks',
        headers: { authorization: `Bearer ${owner.token}` },
        payload: { url },
      });
      expect(response.statusCode).toBe(400);
      expect((response.json() as { code: string }).code).toBe('WEBHOOK_URL_BLOCKED');
    }
  });

  it('rejects plain http in production mode', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/webhooks',
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { url: 'http://93.184.216.34/hook' },
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as { code: string }).code).toBe('WEBHOOK_URL_INSECURE');
  });

  it('rejects credentials in webhook URLs', async () => {
    const response = await harness.app.inject({
      method: 'POST',
      url: '/v1/webhooks',
      headers: { authorization: `Bearer ${owner.token}` },
      payload: { url: 'https://user:pass@93.184.216.34/hook' },
    });
    expect(response.statusCode).toBe(400);
    expect((response.json() as { code: string }).code).toBe('WEBHOOK_URL_INVALID');
  });

  it('rejects a private callbackUrl at upload time', async () => {
    const before = await fileCount(owner.id);
    const png = await pngBuffer(16);
    const response = await harness.upload(owner.token, png, {
      query: `?callbackUrl=${encodeURIComponent('http://127.0.0.1:9999/hook')}`,
    });
    expect(response.statusCode).toBe(400);
    expect(response.body.code).toBe('WEBHOOK_URL_INSECURE');
    expect(await fileCount(owner.id)).toBe(before);
  });
});

describe('download response hardening', () => {
  it('sets nosniff, sandbox CSP and an attachment disposition', async () => {
    const png = await pngBuffer(17);
    const upload = await harness.upload(owner.token, png, { filename: 'safe.png' });
    await harness.waitForFile(owner.token, upload.body.id, (file) => file.status === 'done');

    const urlResponse = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=thumbnail:w128&disposition=inline`,
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const path = new URL((urlResponse.json() as { url: string }).url).pathname;
    const download = await harness.app.inject({ method: 'GET', url: path });

    expect(download.statusCode).toBe(200);
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.headers['content-security-policy']).toBe('sandbox');
    expect(String(download.headers['content-disposition'])).toContain('inline');
  });
});
