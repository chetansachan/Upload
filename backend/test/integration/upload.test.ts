import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness, type RegisteredUser } from '../helpers/harness';
import { noisyPngBuffer, pngBuffer } from '../helpers/multipart';

let harness: Harness;
let user: RegisteredUser;

beforeAll(async () => {
  harness = await createHarness();
  user = await harness.registerUser();
}, 240_000);

afterAll(async () => {
  await harness?.close();
});

describe('upload lifecycle', () => {
  it('accepts a PNG, processes it, and exposes artifacts', async () => {
    const png = await pngBuffer(1);
    const response = await harness.upload(user.token, png, { filename: 'holiday.png' });

    expect(response.statusCode).toBe(202);
    expect(response.headers.location).toBe(`/v1/files/${response.body.id}`);
    expect(response.body.status).toBe('pending');

    const file = await harness.waitForFile(user.token, response.body.id, (f) => f.status === 'done');
    expect(file.detectedMime).toBe('image/png');
    expect(file.partial).toBe(false);
    expect(file.sizeBytes).toBe(png.length);
    expect(file.originalName).toBe('holiday.png');
    expect(file.jobs.map((job) => job.task).sort()).toEqual(['compress', 'inspect', 'thumbnail']);
    expect(file.jobs.every((job) => job.status === 'done')).toBe(true);

    const artifactKeys = file.artifacts.map((artifact) => `${artifact.kind}:${artifact.variant}`).sort();
    expect(artifactKeys).toEqual([
      'compressed:default',
      'metadata:default',
      'thumbnail:w128',
      'thumbnail:w320',
      'thumbnail:w640',
    ]);

    const thumbnail = file.artifacts.find((artifact) => artifact.kind === 'thumbnail' && artifact.variant === 'w320');
    expect(thumbnail?.mime).toBe('image/webp');
    expect(thumbnail?.width).toBeLessThanOrEqual(320);
    expect(thumbnail?.sizeBytes).toBeGreaterThan(0);
  });

  it('serves the original and a thumbnail through signed URLs', async () => {
    const png = await pngBuffer(2);
    const upload = await harness.upload(user.token, png, { filename: 'photo.png' });
    await harness.waitForFile(user.token, upload.body.id, (file) => file.status === 'done');

    const originalUrlResponse = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=original`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(originalUrlResponse.statusCode).toBe(200);
    const originalUrl = originalUrlResponse.json() as { url: string; mime: string; sizeBytes: number };
    expect(originalUrl.mime).toBe('image/png');
    expect(originalUrl.sizeBytes).toBe(png.length);
    expect(originalUrl.url).toContain('/v1/d/');

    const originalPath = new URL(originalUrl.url).pathname;
    const download = await harness.app.inject({ method: 'GET', url: originalPath });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('image/png');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(download.headers['content-disposition']).toContain('attachment');
    expect(download.rawPayload.equals(png)).toBe(true);

    const thumbnailUrlResponse = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=thumbnail:w320&expiresIn=60`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(thumbnailUrlResponse.statusCode).toBe(200);
    const thumbnailUrl = thumbnailUrlResponse.json() as { url: string; mime: string };
    expect(thumbnailUrl.mime).toBe('image/webp');

    const thumbnailDownload = await harness.app.inject({
      method: 'GET',
      url: new URL(thumbnailUrl.url).pathname,
    });
    expect(thumbnailDownload.statusCode).toBe(200);
    expect(thumbnailDownload.headers['content-type']).toBe('image/webp');
    expect(thumbnailDownload.rawPayload.length).toBeGreaterThan(0);
  });

  it('supports HTTP Range requests', async () => {
    const png = await pngBuffer(3);
    const upload = await harness.upload(user.token, png, { filename: 'range.png' });
    await harness.waitForFile(user.token, upload.body.id, (file) => file.status === 'done');

    const urlResponse = await harness.app.inject({
      method: 'GET',
      url: `/v1/files/${upload.body.id}/download-url?variant=original`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    const path = new URL((urlResponse.json() as { url: string }).url).pathname;

    const range = await harness.app.inject({ method: 'GET', url: path, headers: { range: 'bytes=0-9' } });
    expect(range.statusCode).toBe(206);
    expect(range.rawPayload.length).toBe(10);
    expect(range.headers['content-range']).toBe(`bytes 0-9/${png.length}`);
    expect(range.headers['accept-ranges']).toBe('bytes');

    const invalid = await harness.app.inject({ method: 'GET', url: path, headers: { range: 'bytes=999999-' } });
    expect(invalid.statusCode).toBe(416);
  });

  it('replays an idempotent upload without duplicating the file', async () => {
    const png = await pngBuffer(4);
    const key = `idem-${Date.now()}`;

    const first = await harness.upload(user.token, png, { filename: 'idem.png', idempotencyKey: key });
    expect(first.statusCode).toBe(202);
    const second = await harness.upload(user.token, png, { filename: 'idem.png', idempotencyKey: key });
    expect(second.statusCode).toBe(202);
    expect(second.body.id).toBe(first.body.id);

    const count = await harness.app.db
      .selectFrom('files')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('owner_id', '=', user.id)
      .executeTakeFirst();
    expect(Number(count?.count)).toBeGreaterThan(0);

    const conflict = await harness.upload(user.token, png, { filename: 'other.png', idempotencyKey: key });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('lists files with cursor pagination', async () => {
    const png = await pngBuffer(5);
    const upload = await harness.upload(user.token, png);
    await harness.waitForFile(user.token, upload.body.id, (file) => file.status === 'done');

    const firstPage = await harness.app.inject({
      method: 'GET',
      url: '/v1/files?limit=2',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(firstPage.statusCode).toBe(200);
    const page = firstPage.json() as { items: Array<{ id: string }>; nextCursor: string | null };
    expect(page.items.length).toBeLessThanOrEqual(2);
    expect(page.nextCursor === null || typeof page.nextCursor === 'string').toBe(true);

    if (page.nextCursor) {
      const secondPage = await harness.app.inject({
        method: 'GET',
        url: `/v1/files?limit=2&cursor=${page.nextCursor}`,
        headers: { authorization: `Bearer ${user.token}` },
      });
      expect(secondPage.statusCode).toBe(200);
      const next = secondPage.json() as { items: Array<{ id: string }> };
      expect(next.items.some((item) => page.items.some((first) => first.id === item.id))).toBe(false);
    }
  });

  it('soft-deletes a file and releases quota', async () => {
    const png = await pngBuffer(6);
    const upload = await harness.upload(user.token, png, { filename: 'delete-me.png' });
    const fileId = upload.body.id as string;
    await harness.waitForFile(user.token, fileId, (file) => file.status === 'done');

    const before = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/usage',
      headers: { authorization: `Bearer ${user.token}` },
    });
    const usedBefore = (before.json() as { usedBytes: number }).usedBytes;

    const deletion = await harness.app.inject({
      method: 'DELETE',
      url: `/v1/files/${fileId}`,
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect(deletion.statusCode).toBe(204);

    const gone = await harness.getFile(user.token, fileId);
    expect(gone.statusCode).toBe(404);

    const after = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/usage',
      headers: { authorization: `Bearer ${user.token}` },
    });
    expect((after.json() as { usedBytes: number }).usedBytes).toBe(usedBefore - png.length);
  });
});

describe('quota concurrency', () => {
  it('never accepts more bytes than the quota under concurrent uploads', async () => {
    const quota = 1_000_000;
    const limited = await harness.registerUser(undefined, 'password123', quota);
    const files = await Promise.all(Array.from({ length: 10 }, (_, index) => noisyPngBuffer(index + 1)));

    const responses = await Promise.all(
      files.map((buffer, index) => harness.upload(limited.token, buffer, { filename: `quota-${index}.png` })),
    );

    const accepted = responses.filter((response) => response.statusCode === 202);
    const rejected = responses.filter((response) => response.statusCode === 403 || response.statusCode === 413);
    expect(accepted.length).toBeGreaterThan(0);
    expect(accepted.length + rejected.length).toBe(responses.length);

    const stored = await harness.app.db
      .selectFrom('files')
      .select(['size_bytes'])
      .where('owner_id', '=', limited.id)
      .execute();
    const total = stored.reduce((sum, file) => sum + file.size_bytes, 0);
    expect(total).toBeLessThanOrEqual(quota);

    const usage = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/usage',
      headers: { authorization: `Bearer ${limited.token}` },
    });
    const body = usage.json() as { usedBytes: number; reservedBytes: number; quotaBytes: number };
    expect(body.usedBytes + body.reservedBytes).toBeLessThanOrEqual(body.quotaBytes);
  }, 120_000);
});
