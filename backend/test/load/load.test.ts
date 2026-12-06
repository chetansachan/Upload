import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../helpers/harness';
import { multipartBody } from '../helpers/multipart';

/**
 * Guarded concurrency/throughput test. Run with:
 *   RUN_LOAD_TESTS=1 npm run test:load
 *
 * It uploads many concurrent PDFs (magic-byte valid, workers disabled) and
 * verifies quota accounting holds under contention. For the flat-RSS proof,
 * use scripts/load-test.ts against a running API and sample the API process's
 * RSS (e.g. `docker stats --no-stream`).
 */
const enabled = process.env.RUN_LOAD_TESTS === '1';

describe.skipIf(!enabled)('concurrent upload load', () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await createHarness({
      startWorkers: false,
      env: { MAX_FILE_BYTES: '104857600', DEFAULT_QUOTA_BYTES: '1073741824', RATE_LIMIT_MAX: '100000' },
    });
  }, 240_000);

  afterAll(async () => {
    await harness?.close();
  });

  it('handles 16 concurrent 1 MiB uploads without exceeding quota', async () => {
    const user = await harness.registerUser();
    const payload = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(1024 * 1024, 0x42)]);

    const responses = await Promise.all(
      Array.from({ length: 16 }, (_, index) => {
        const body = multipartBody(payload, `load-${index}.pdf`, 'application/pdf');
        return harness.app.inject({
          method: 'POST',
          url: '/v1/files?tasks=pdf_info',
          headers: { ...body.headers, authorization: `Bearer ${user.token}` },
          payload: body.payload,
        });
      }),
    );

    expect(responses.filter((response) => response.statusCode === 202)).toHaveLength(16);

    const usage = await harness.app.inject({
      method: 'GET',
      url: '/v1/me/usage',
      headers: { authorization: `Bearer ${user.token}` },
    });
    const body = usage.json() as { usedBytes: number; reservedBytes: number; quotaBytes: number };
    expect(body.usedBytes + body.reservedBytes).toBeLessThanOrEqual(body.quotaBytes);
    expect(body.usedBytes).toBe(16 * payload.length);
  }, 120_000);
});
