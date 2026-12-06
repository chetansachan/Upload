import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, access, readdir } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline as pipelineCallback, Transform, type Readable } from 'node:stream';
import { promisify } from 'node:util';
import { AppError } from '../shared/errors';
import type { ListedObject, StorageDriver, UploadSink } from './types';
import type { StorageKey } from './keys';

const pipeline = promisify(pipelineCallback);

export class LocalStorageDriver implements StorageDriver {
  readonly kind = 'local' as const;
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private resolve(key: StorageKey): string {
    const full = resolve(this.root, key);
    if (full !== this.root && !full.startsWith(this.root + sep)) {
      throw new AppError('INVALID_STORAGE_KEY', 500, 'Storage key escapes the storage root');
    }
    return full;
  }

  createUpload(key: StorageKey, _options?: { contentType?: string }): UploadSink {
    const finalPath = this.resolve(key);
    const tempPath = join(this.root, `.tmp`, `${randomUUID()}.part`);
    let sizeBytes = 0;

    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        sizeBytes += chunk.length;
        callback(null, chunk);
      },
    });

    const writePromise = (async () => {
      await mkdir(dirname(tempPath), { recursive: true });
      await mkdir(dirname(finalPath), { recursive: true });
      await pipeline(counter, createWriteStream(tempPath));
      await rename(tempPath, finalPath);
      return { sizeBytes };
    })();

    return {
      writable: counter,
      complete: writePromise,
      abort: async () => {
        counter.destroy();
        await writePromise.catch(() => undefined);
        await rm(tempPath, { force: true }).catch(() => undefined);
        await rm(finalPath, { force: true }).catch(() => undefined);
      },
    };
  }

  async putStream(key: StorageKey, source: Readable): Promise<{ sizeBytes: number }> {
    const upload = this.createUpload(key);
    try {
      await pipeline(source as unknown as NodeJS.ReadableStream, upload.writable);
      return await upload.complete;
    } catch (error) {
      await upload.abort();
      throw error;
    }
  }

  async getStream(key: StorageKey, options?: { start?: number; end?: number }) {
    const path = this.resolve(key);
    let info;
    try {
      info = await stat(path);
    } catch {
      throw new AppError('OBJECT_NOT_FOUND', 404, 'Stored object not found');
    }
    if (!info.isFile()) throw new AppError('OBJECT_NOT_FOUND', 404, 'Stored object not found');
    const start = options?.start;
    const end = options?.end;
    const stream =
      start === undefined && end === undefined
        ? createReadStream(path)
        : createReadStream(path, { start: start ?? 0, end: end ?? Math.max(0, info.size - 1) });
    return { stream, sizeBytes: info.size };
  }

  async delete(key: StorageKey): Promise<void> {
    await rm(this.resolve(key), { force: true });
  }

  async exists(key: StorageKey): Promise<boolean> {
    try {
      await access(this.resolve(key));
      return true;
    } catch {
      return false;
    }
  }

  async size(key: StorageKey): Promise<number> {
    const info = await stat(this.resolve(key));
    return info.size;
  }

  async presignGet(): Promise<string | null> {
    return null;
  }

  async ready(): Promise<boolean> {
    try {
      await mkdir(this.root, { recursive: true });
      await writeFileProbe(this.root);
      return true;
    } catch {
      return false;
    }
  }

  async *list(prefix: string): AsyncIterable<ListedObject> {
    const base = this.resolve(prefix as StorageKey);
    let entries;
    try {
      entries = await walk(base);
    } catch {
      return;
    }
    for (const entry of entries) {
      const relative = entry.path.slice(this.root.length + 1).split(sep).join('/');
      yield { key: relative, sizeBytes: entry.size, lastModified: entry.mtime };
    }
  }
}

async function writeFileProbe(root: string): Promise<void> {
  const probe = join(root, `.ready-${randomUUID()}`);
  await rm(probe, { force: true });
}

interface WalkEntry {
  path: string;
  size: number;
  mtime: Date;
}

async function walk(dir: string): Promise<WalkEntry[]> {
  const out: WalkEntry[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.name.startsWith('.ready-')) continue;
    if (entry.isDirectory()) {
      out.push(...(await walk(path)));
    } else if (entry.isFile()) {
      const info = await stat(path);
      out.push({ path, size: info.size, mtime: info.mtime });
    }
  }
  return out;
}
