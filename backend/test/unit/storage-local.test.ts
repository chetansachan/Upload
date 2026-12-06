import { describe, expect, it } from 'vitest';
import { LocalStorageDriver } from '../../src/storage/local.driver';
import { keys } from '../../src/storage/keys';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

describe('LocalStorageDriver', () => {
  it('writes, reads and deletes objects', async () => {
    const root = await mkdtemp(join(tmpdir(), 'file-service-storage-'));
    try {
      const driver = new LocalStorageDriver(root);
      const key = keys.original(randomUUID(), randomUUID());
      const data = Buffer.from('hello object storage');

      const result = await driver.putStream(key, Readable.from([data]));
      expect(result.sizeBytes).toBe(data.length);
      expect(await driver.exists(key)).toBe(true);
      expect(await driver.size(key)).toBe(data.length);

      const stored = await driver.getStream(key);
      const chunks: Buffer[] = [];
      for await (const chunk of stored.stream) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).equals(data)).toBe(true);

      await driver.delete(key);
      expect(await driver.exists(key)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('supports byte ranges', async () => {
    const root = await mkdtemp(join(tmpdir(), 'file-service-storage-'));
    try {
      const driver = new LocalStorageDriver(root);
      const key = keys.original(randomUUID(), randomUUID());
      await driver.putStream(key, Readable.from([Buffer.from('0123456789')]));

      const stored = await driver.getStream(key, { start: 2, end: 5 });
      const chunks: Buffer[] = [];
      for await (const chunk of stored.stream) chunks.push(Buffer.from(chunk));
      expect(Buffer.concat(chunks).toString()).toBe('2345');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('aborts an upload without leaving a partial object', async () => {
    const root = await mkdtemp(join(tmpdir(), 'file-service-storage-'));
    try {
      const driver = new LocalStorageDriver(root);
      const key = keys.original(randomUUID(), randomUUID());
      const upload = driver.createUpload(key);
      upload.writable.write(Buffer.alloc(10));
      await upload.abort();
      expect(await driver.exists(key)).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('rejects a key that escapes the storage root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'file-service-storage-'));
    try {
      const driver = new LocalStorageDriver(root);
      await expect(driver.getStream('../etc/passwd' as never)).rejects.toThrow();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reports readiness', async () => {
    const root = await mkdtemp(join(tmpdir(), 'file-service-storage-'));
    try {
      expect(await new LocalStorageDriver(root).ready()).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
