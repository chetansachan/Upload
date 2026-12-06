import type { Readable } from 'node:stream';
import type { AppConfig } from '../../config/env';
import { ClamAvScanner } from './clamav';

export interface ScanResult {
  clean: boolean;
  signature?: string;
  skipped?: boolean;
}

export interface Scanner {
  readonly name: string;
  scan(stream: Readable, signal: AbortSignal): Promise<ScanResult>;
}

export class NoopScanner implements Scanner {
  readonly name = 'noop';

  async scan(stream: Readable): Promise<ScanResult> {
    stream.resume();
    return { clean: true, skipped: true };
  }
}

export function createScanner(config: AppConfig): Scanner {
  if (config.SCANNER === 'clamav') {
    return new ClamAvScanner(config.CLAMAV_HOST, config.CLAMAV_PORT, config.CLAMAV_TIMEOUT_MS);
  }
  return new NoopScanner();
}
