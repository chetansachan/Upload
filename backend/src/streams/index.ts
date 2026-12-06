import { createHash, type Hash } from 'node:crypto';
import { Transform, type TransformCallback } from 'node:stream';
import { AppError, Errors } from '../shared/errors';

/**
 * Buffers the first `bytes` bytes, invokes `onHead`, then releases the buffered
 * bytes and passes the rest through untouched. A rejection from `onHead`
 * destroys the stream, which aborts the upload.
 */
export class Sniff extends Transform {
  private head: Buffer[] = [];
  private length = 0;
  private decided = false;

  constructor(private readonly options: { bytes: number; onHead: (head: Buffer) => Promise<void> | void }) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    if (this.decided) {
      callback(null, chunk);
      return;
    }
    this.head.push(chunk);
    this.length += chunk.length;
    if (this.length < this.options.bytes) {
      callback();
      return;
    }
    void this.decide().then(
      () => callback(),
      (error: Error) => callback(error),
    );
  }

  override _flush(callback: TransformCallback): void {
    if (this.decided) {
      callback();
      return;
    }
    void this.decide().then(
      () => callback(),
      (error: Error) => callback(error),
    );
  }

  private async decide(): Promise<void> {
    this.decided = true;
    const head = Buffer.concat(this.head);
    this.head = [];
    this.length = 0;
    await this.options.onHead(head);
    if (head.length > 0) this.push(head);
  }
}

export class ByteLimit extends Transform {
  private seen = 0;

  constructor(private readonly maxBytes: number) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    this.seen += chunk.length;
    if (this.seen > this.maxBytes) {
      callback(new AppError('FILE_TOO_LARGE', 413, `File exceeds the maximum size of ${this.maxBytes} bytes`));
      return;
    }
    callback(null, chunk);
  }
}

export class HashTransform extends Transform {
  private readonly hash: Hash = createHash('sha256');
  private digestValue: string | null = null;

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    this.hash.update(chunk);
    callback(null, chunk);
  }

  /** SHA-256 of every byte seen so far (safe to call mid-stream). */
  digest(): string {
    if (this.digestValue === null) this.digestValue = this.hash.copy().digest('hex');
    return this.digestValue;
  }
}

export class IdleTimeout extends Transform {
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly timeoutMs: number) {
    super();
    this.arm();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback): void {
    this.arm();
    callback(null, chunk);
  }

  override _flush(callback: TransformCallback): void {
    this.disarm();
    callback();
  }

  override _destroy(error: Error | null, callback: (error: Error | null) => void): void {
    this.disarm();
    callback(error);
  }

  private arm(): void {
    this.disarm();
    if (this.timeoutMs <= 0) return;
    this.timer = setTimeout(() => {
      this.destroy(new AppError('UPLOAD_IDLE_TIMEOUT', 408, 'Upload stalled: no data received in time'));
    }, this.timeoutMs);
    this.timer.unref?.();
  }

  private disarm(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}

export function assertByteLength(size: number, maxBytes: number): void {
  if (size > maxBytes) throw Errors.payloadTooLarge(`File exceeds the maximum size of ${maxBytes} bytes`);
}
