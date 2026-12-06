import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { ClamAvScanner } from '../../src/processing/scan/clamav';

/**
 * Slow, optional suite. Run with:
 *   RUN_CLAMAV_TESTS=1 npm run test:optional
 *
 * The ClamAV image downloads virus signatures on first start, so this can take
 * a few minutes. The EICAR string is harmless by design.
 */
const enabled = process.env.RUN_CLAMAV_TESTS === '1';
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

describe.skipIf(!enabled)('ClamAV scanner', () => {
  let container: StartedTestContainer;
  let scanner: ClamAvScanner;

  beforeAll(async () => {
    container = await new GenericContainer('clamav/clamav:stable')
      .withExposedPorts(3310)
      .withWaitStrategy(Wait.forLogMessage(/Listening daemon/, 1))
      .withStartupTimeout(600_000)
      .start();
    scanner = new ClamAvScanner(container.getHost(), container.getMappedPort(3310), 60_000);
  }, 660_000);

  afterAll(async () => {
    await container?.stop();
  });

  it('detects the EICAR test string', async () => {
    const result = await scanner.scan(Readable.from([Buffer.from(EICAR)]), new AbortController().signal);
    expect(result.clean).toBe(false);
    expect(result.signature ?? '').toMatch(/EICAR/i);
  }, 120_000);

  it('passes clean content', async () => {
    const result = await scanner.scan(
      Readable.from([Buffer.from('this file is perfectly fine')]),
      new AbortController().signal,
    );
    expect(result.clean).toBe(true);
  }, 120_000);
});
