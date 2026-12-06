import { createHash } from 'node:crypto';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { describe, expect, it } from 'vitest';
import { ByteLimit, HashTransform, IdleTimeout, Sniff } from '../../src/streams';
import { AppError } from '../../src/shared/errors';

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(500, 7),
]);

function chunked(buffer: Buffer, size: number): Readable {
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < buffer.length; offset += size) {
    chunks.push(buffer.subarray(offset, offset + size));
  }
  return Readable.from(chunks);
}

function collector(): { writable: Writable; buffer: () => Buffer } {
  const chunks: Buffer[] = [];
  return {
    writable: new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(Buffer.from(chunk));
        callback();
      },
    }),
    buffer: () => Buffer.concat(chunks),
  };
}

describe('Sniff', () => {
  it('buffers the head across 1-byte chunks and passes every byte through unchanged', async () => {
    let head: Buffer = Buffer.alloc(0);
    const sniff = new Sniff({
      bytes: 4100,
      onHead: async (bytes) => {
        head = bytes;
      },
    });
    const sink = collector();
    await pipeline(chunked(png, 1), sniff, sink.writable);

    expect(head.equals(png)).toBe(true);
    expect(sink.buffer().equals(png)).toBe(true);
  });

  it('decides once the head threshold is reached and streams the remainder', async () => {
    const large = Buffer.alloc(9000, 3);
    const heads: Buffer[] = [];
    const sniff = new Sniff({
      bytes: 4100,
      onHead: async (bytes) => {
        heads.push(bytes);
      },
    });
    const sink = collector();
    await pipeline(chunked(large, 1), sniff, sink.writable);

    expect(heads).toHaveLength(1);
    expect(heads[0]?.length).toBeGreaterThanOrEqual(4100);
    expect(heads[0]?.length).toBeLessThan(9000);
    expect(sink.buffer().equals(large)).toBe(true);
  });

  it('destroys the stream when the head is rejected', async () => {
    const sniff = new Sniff({
      bytes: 4,
      onHead: () => {
        throw new AppError('UNSUPPORTED_MEDIA_TYPE', 415, 'no');
      },
    });
    await expect(pipeline(chunked(Buffer.from('not-an-image'), 2), sniff, collector().writable)).rejects.toMatchObject(
      { code: 'UNSUPPORTED_MEDIA_TYPE' },
    );
  });
});

describe('ByteLimit', () => {
  it('passes data at or below the limit', async () => {
    const sink = collector();
    await pipeline(chunked(Buffer.alloc(100), 10), new ByteLimit(100), sink.writable);
    expect(sink.buffer().length).toBe(100);
  });

  it('fails with FILE_TOO_LARGE when the limit is exceeded', async () => {
    await expect(
      pipeline(chunked(Buffer.alloc(101), 10), new ByteLimit(100), collector().writable),
    ).rejects.toMatchObject({ code: 'FILE_TOO_LARGE', httpStatus: 413 });
  });
});

describe('HashTransform', () => {
  it('computes SHA-256 without altering the stream', async () => {
    const hash = new HashTransform();
    const sink = collector();
    await pipeline(chunked(png, 7), hash, sink.writable);
    expect(hash.digest()).toBe(createHash('sha256').update(png).digest('hex'));
    expect(sink.buffer().equals(png)).toBe(true);
  });

  it('returns a stable digest when called more than once', async () => {
    const hash = new HashTransform();
    await pipeline(chunked(png, 64), hash, collector().writable);
    expect(hash.digest()).toBe(hash.digest());
  });
});

describe('IdleTimeout', () => {
  it('aborts when the source stalls', async () => {
    async function* slow(): AsyncGenerator<Buffer> {
      yield Buffer.alloc(4);
      await new Promise((resolve) => setTimeout(resolve, 120));
      yield Buffer.alloc(4);
    }
    await expect(pipeline(Readable.from(slow()), new IdleTimeout(20), collector().writable)).rejects.toMatchObject({
      code: 'UPLOAD_IDLE_TIMEOUT',
    });
  });

  it('does not fire for a fast stream', async () => {
    const sink = collector();
    await pipeline(chunked(Buffer.alloc(50), 5), new IdleTimeout(50), sink.writable);
    expect(sink.buffer().length).toBe(50);
  });
});

describe('streaming behaviour', () => {
  it('forwards bytes downstream before the source finishes (no whole-file buffering)', async () => {
    let sourceFinished = false;
    let forwardedBeforeEnd = false;
    let received = 0;

    const sink = new Writable({
      write(chunk, _encoding, callback) {
        received += Buffer.from(chunk).length;
        if (!sourceFinished && received > 0) forwardedBeforeEnd = true;
        callback();
      },
    });

    async function* source(): AsyncGenerator<Buffer> {
      for (let index = 0; index < 16; index += 1) {
        yield Buffer.alloc(64 * 1024, index);
      }
      sourceFinished = true;
    }

    await pipeline(
      Readable.from(source()),
      new Sniff({ bytes: 4100, onHead: async () => undefined }),
      new ByteLimit(10 * 1024 * 1024),
      new HashTransform(),
      sink,
    );

    expect(forwardedBeforeEnd).toBe(true);
    expect(received).toBe(16 * 64 * 1024);
  });
});
