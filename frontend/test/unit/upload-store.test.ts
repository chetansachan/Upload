import { describe, expect, it } from 'vitest';
import { createUploadStore } from '../../src/lib/uploads/store';
import type { UploadRecord } from '../../src/lib/uploads/store';

function record(overrides: Partial<UploadRecord> = {}): UploadRecord {
  return {
    id: 'u1',
    name: 'photo.png',
    size: 1000,
    type: 'image/png',
    lastModified: 1,
    status: 'queued',
    loaded: 0,
    total: 1000,
    progress: 0,
    attempts: 0,
    maxAttempts: 4,
    idempotencyKey: 'key',
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('upload store', () => {
  it('enqueues newest first and updates records', () => {
    const store = createUploadStore();
    store.enqueue(record({ id: 'a' }));
    store.enqueue(record({ id: 'b' }));
    expect(store.getState().order).toEqual(['b', 'a']);
    store.update('a', { status: 'uploading', loaded: 400 });
    expect(store.getState().records.a?.status).toBe('uploading');
    expect(store.getState().records.a?.loaded).toBe(400);
  });

  it('returns the next queued task in order', () => {
    const store = createUploadStore();
    store.enqueue(record({ id: 'a', status: 'uploading' }));
    store.enqueue(record({ id: 'b', status: 'queued' }));
    store.enqueue(record({ id: 'c', status: 'queued' }));
    expect(store.nextQueued()?.id).toBe('c');
  });

  it('clears finished records but keeps active ones', () => {
    const store = createUploadStore();
    store.enqueue(record({ id: 'queued', status: 'queued' }));
    store.enqueue(record({ id: 'accepted', status: 'accepted' }));
    store.enqueue(record({ id: 'failed', status: 'failed' }));
    store.enqueue(record({ id: 'rejected', status: 'rejected' }));
    store.enqueue(record({ id: 'canceled', status: 'canceled' }));
    store.clearFinished();
    expect(store.getState().order).toEqual(['queued']);
  });

  it('removes a record', () => {
    const store = createUploadStore();
    store.enqueue(record({ id: 'a' }));
    store.remove('a');
    expect(store.getState().order).toEqual([]);
    expect(store.get('a')).toBeUndefined();
  });

  it('ignores updates for unknown records', () => {
    const store = createUploadStore();
    store.update('missing', { status: 'failed' });
    expect(store.getState().order).toEqual([]);
  });
});
