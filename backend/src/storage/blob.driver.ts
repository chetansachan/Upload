import { del, head, list, put } from '@vercel/blob';
import { Readable, Writable } from 'node:stream';
import { AppError } from '../shared/errors';
import type { ListedObject, StorageDriver, UploadSink } from './types';
import type { StorageKey } from './keys';

/**
 * Vercel Blob storage driver.
 *
 * Blob has no streaming upload API, so `createUpload` buffers the request body
 * in memory (bounded by the app's own MAX_FILE_BYTES) and issues a single
 * `put`. Reads proxy range requests straight from the blob CDN URL so large
 * downloads and resumable requests still work without buffering.
 */
export class BlobStorageDriver implements StorageDriver {
  readonly kind = 'blob' as const;

  createUpload(key: StorageKey, options?: { contentType?: string }): UploadSink {
    const chunks: Buffer[] = [];
    let sizeBytes = 0;
    let aborted = false;

    const writable = new Writable({
      write(chunk, _encoding, callback) {
        if (aborted) {
          callback();
          return;
        }
        chunks.push(Buffer.from(chunk));
        sizeBytes += chunk.length;
        callback();
      },
    });

    const complete = new Promise<{ sizeBytes: number }>((resolve, reject) => {
      writable.on('finish', () => {
        if (aborted) {
          reject(new AppError('UPLOAD_ABORTED', 499, 'Upload aborted'));
          return;
        }
        void (async () => {
          try {
            await put(key, Buffer.concat(chunks), {
              access: 'public',
              addRandomSuffix: false,
              ...(options?.contentType ? { contentType: options.contentType } : {}),
            });
            resolve({ sizeBytes });
          } catch (error) {
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        })();
      });
      writable.on('error', reject);
    });

    return {
      writable,
      complete,
      abort: async () => {
        aborted = true;
        chunks.length = 0;
        await del(key).catch(() => undefined);
      },
    };
  }

  async putStream(
    key: StorageKey,
    source: Readable,
    options?: { contentType?: string },
  ): Promise<{ sizeBytes: number }> {
    const upload = this.createUpload(key, options);
    try {
      await new Promise<void>((resolve, reject) => {
        source.on('error', reject);
        upload.writable.on('error', reject);
        upload.writable.on('finish', () => resolve());
        source.pipe(upload.writable);
      });
      return await upload.complete;
    } catch (error) {
      await upload.abort();
      throw error;
    }
  }

  async getStream(
    key: StorageKey,
    options?: { start?: number; end?: number },
  ): Promise<{ stream: Readable; sizeBytes: number }> {
    let url: string;
    let sizeBytes: number;
    try {
      const meta = await head(key);
      url = meta.url;
      sizeBytes = meta.size;
    } catch {
      throw new AppError('OBJECT_NOT_FOUND', 404, 'Stored object not found');
    }

    const headers: Record<string, string> = {};
    if (options?.start !== undefined || options?.end !== undefined) {
      const start = options?.start ?? 0;
      headers.range = `bytes=${start}-${options?.end ?? ''}`;
    }

    const response = await fetch(url, { headers });
    if (!response.ok || !response.body) {
      throw new AppError('OBJECT_NOT_FOUND', 404, 'Stored object not found');
    }
    const ranged = Number(response.headers.get('content-range')?.split('/')[1] ?? NaN);
    return {
      stream: Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      sizeBytes: Number.isFinite(ranged) ? ranged : sizeBytes,
    };
  }

  async delete(key: StorageKey): Promise<void> {
    await del(key);
  }

  async exists(key: StorageKey): Promise<boolean> {
    try {
      await head(key);
      return true;
    } catch {
      return false;
    }
  }

  async size(key: StorageKey): Promise<number> {
    try {
      const meta = await head(key);
      return meta.size;
    } catch {
      throw new AppError('OBJECT_NOT_FOUND', 404, 'Stored object not found');
    }
  }

  /** Public blob URLs are stable and do not expire. */
  async presignGet(key: StorageKey, options: { filename?: string }): Promise<string | null> {
    try {
      const meta = await head(key);
      void options;
      return meta.url;
    } catch {
      return null;
    }
  }

  async *list(prefix: string): AsyncIterable<ListedObject> {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, limit: 1000, ...(cursor ? { cursor } : {}) });
      for (const blob of page.blobs) {
        yield {
          key: blob.pathname,
          sizeBytes: blob.size,
          lastModified: new Date(blob.uploadedAt),
        };
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }

  async ready(): Promise<boolean> {
    try {
      await list({ limit: 1 });
      return true;
    } catch {
      return false;
    }
  }
}