import { describe, expect, it, vi } from 'vitest';
import { UploadManager, type UploadEvents, type UploadTransport } from '../../src/lib/uploads/UploadManager';
import { createUploadStore, type UploadStore } from '../../src/lib/uploads/store';
import { defaultLimits, type UploadLimits } from '../../src/lib/uploads/limits';
import { UploadTask } from '../../src/lib/uploads/UploadTask';
import type { XhrUploadResult } from '../../src/lib/uploads/xhrUpload';
import type { Detector } from '../../src/lib/uploads/validate';
import { pngFile, waitUntil } from '../auth';

const success = (fileId = 'file-1'): XhrUploadResult => ({ ok: true, fileId, replayed: false });

const httpError = (status: number, code: string, extra: Partial<Extract<XhrUploadResult, { ok: false }>> = {}) =>
  ({
    ok: false,
    kind: 'http',
    status,
    problem: {
      type: 'about:blank',
      title: code,
      status,
      detail: `${code} detail`,
      code,
    },
    ...extra,
  }) as XhrUploadResult;

function setup(options: {
  transport: UploadTransport;
  concurrency?: number;
  limits?: UploadLimits;
  detect?: Detector;
  refreshSession?: () => Promise<boolean>;
  events?: UploadEvents;
}) {
  const store = createUploadStore();
  const delays: number[] = [];
  const manager = new UploadManager({
    store,
    transport: options.transport,
    concurrency: options.concurrency ?? 2,
    getLimits: () => options.limits ?? defaultLimits(),
    detect: options.detect ?? (async () => ({ mime: 'image/png' })),
    ...(options.refreshSession ? { refreshSession: options.refreshSession } : {}),
    delay: async (ms) => {
      delays.push(ms);
    },
    now: () => Date.now(),
    random: () => 0.5,
    events: options.events,
  });
  return { store, manager, delays };
}

function records(store: UploadStore) {
  return Object.values(store.getState().records);
}

function status(store: UploadStore, id: string) {
  return store.getState().records[id]?.status;
}

describe('UploadManager', () => {
  it('respects the concurrency limit', async () => {
    let active = 0;
    let maxActive = 0;
    const transport: UploadTransport = async ({ task, onProgress }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      onProgress(task.file.size, task.file.size);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      return success(`file-${task.id}`);
    };
    const { store, manager } = setup({ transport, concurrency: 2 });

    manager.add(Array.from({ length: 5 }, (_, index) => pngFile(`photo-${index}.png`)));
    await waitUntil(() => records(store).every((record) => record.status === 'accepted'));

    expect(maxActive).toBe(2);
    expect(records(store)).toHaveLength(5);
  });

  it('reports upload progress through the store', async () => {
    let release!: (result: XhrUploadResult) => void;
    const transport: UploadTransport = ({ onProgress }) =>
      new Promise<XhrUploadResult>((resolve) => {
        release = resolve;
        onProgress(400, 1000);
      });
    const { store, manager } = setup({ transport });
    manager.add([pngFile('progress.png')]);
    const id = records(store)[0]?.id as string;
    await waitUntil(() => status(store, id) === 'uploading');
    expect(store.getState().records[id]?.loaded).toBe(400);

    release(success('progress-file'));
    await waitUntil(() => status(store, id) === 'accepted');
    expect(store.getState().records[id]?.progress).toBe(1);
    expect(store.getState().records[id]?.fileId).toBe('progress-file');
  });

  it('retries transient failures with exponential backoff and reuses the idempotency key', async () => {
    const keys: string[] = [];
    let calls = 0;
    const transport: UploadTransport = async ({ task }) => {
      calls += 1;
      keys.push(task.record.idempotencyKey);
      return calls < 3 ? httpError(500, 'INTERNAL_ERROR') : success();
    };
    const { store, manager, delays } = setup({ transport });
    manager.add([pngFile('retry.png')]);
    const id = records(store)[0]?.id as string;

    await waitUntil(() => status(store, id) === 'accepted');
    expect(calls).toBe(3);
    expect(delays).toEqual([250, 500]);
    expect(new Set(keys).size).toBe(1);
    expect(store.getState().records[id]?.attempts).toBe(3);
  });

  it('does not retry permanent failures', async () => {
    const transport = vi.fn<UploadTransport>(async () => httpError(413, 'FILE_TOO_LARGE'));
    const { store, manager, delays } = setup({ transport });
    manager.add([pngFile('big.png')]);
    const id = records(store)[0]?.id as string;

    await waitUntil(() => status(store, id) === 'rejected');
    expect(transport).toHaveBeenCalledTimes(1);
    expect(delays).toHaveLength(0);
    expect(store.getState().records[id]?.errorCode).toBe('FILE_TOO_LARGE');
  });

  it('honours Retry-After on 429', async () => {
    let calls = 0;
    const transport: UploadTransport = async () => {
      calls += 1;
      return calls === 1
        ? httpError(429, 'RATE_LIMITED', { retryAfterSeconds: 2 })
        : success();
    };
    const { store, manager, delays } = setup({ transport });
    manager.add([pngFile('rate.png')]);
    const id = records(store)[0]?.id as string;

    await waitUntil(() => status(store, id) === 'accepted');
    expect(delays).toEqual([2000]);
  });

  it('refreshes the session once on 401 and retries', async () => {
    let calls = 0;
    const transport: UploadTransport = async () => {
      calls += 1;
      return calls === 1 ? httpError(401, 'UNAUTHORIZED') : success();
    };
    const refreshSession = vi.fn(async () => true);
    const { store, manager } = setup({ transport, refreshSession });
    manager.add([pngFile('auth.png')]);
    const id = records(store)[0]?.id as string;

    await waitUntil(() => status(store, id) === 'accepted');
    expect(refreshSession).toHaveBeenCalledTimes(1);
    expect(calls).toBe(2);
  });

  it('cancels an in-flight upload through its abort signal', async () => {
    const terminal = vi.fn();
    const transport: UploadTransport = ({ signal }) =>
      new Promise<XhrUploadResult>((resolve) => {
        signal.addEventListener('abort', () => resolve({ ok: false, kind: 'canceled' }));
      });
    const { store, manager } = setup({ transport, events: { onTerminal: terminal } });
    manager.add([pngFile('cancel.png')]);
    const id = records(store)[0]?.id as string;
    await waitUntil(() => status(store, id) === 'uploading');

    manager.cancel(id);
    await waitUntil(() => status(store, id) === 'canceled');
    expect(terminal).toHaveBeenCalled();
  });

  it('pauses while offline and resumes when back online', async () => {
    let calls = 0;
    const transport: UploadTransport = ({ signal }) => {
      calls += 1;
      if (calls === 1) {
        return new Promise<XhrUploadResult>((resolve) => {
          signal.addEventListener('abort', () => resolve({ ok: false, kind: 'canceled' }));
        });
      }
      return Promise.resolve(success());
    };
    const { store, manager } = setup({ transport, concurrency: 1 });
    manager.add([pngFile('offline.png')]);
    const id = records(store)[0]?.id as string;
    await waitUntil(() => status(store, id) === 'uploading');

    manager.handleOffline();
    await waitUntil(() => status(store, id) === 'paused');
    expect(store.getState().records[id]?.pauseReason).toBe('offline');

    manager.handleOnline();
    await waitUntil(() => status(store, id) === 'accepted');
    expect(calls).toBe(2);
  });

  it('pauses the rest of the batch when the quota is exhausted', async () => {
    const transport: UploadTransport = async () => httpError(403, 'QUOTA_EXCEEDED');
    const { store, manager } = setup({ transport, concurrency: 1 });
    manager.add(Array.from({ length: 3 }, (_, index) => pngFile(`quota-${index}.png`)));

    await waitUntil(() => records(store).some((record) => record.status === 'failed'));
    await waitUntil(() => records(store).filter((record) => record.status === 'paused').length === 2);
    const paused = records(store).filter((record) => record.status === 'paused');
    expect(paused.every((record) => record.pauseReason === 'quota')).toBe(true);

    manager.resumePaused();
    await waitUntil(() => records(store).every((record) => record.status === 'failed' || record.status === 'paused'));
  });

  it('deduplicates files within a batch and against the current queue', () => {
    const transport: UploadTransport = async () => success();
    const { store, manager } = setup({ transport, concurrency: 1 });
    const file = pngFile('same.png');
    const first = manager.add([file, file]);
    expect(first.added).toHaveLength(1);
    expect(first.duplicates).toBe(1);

    manager.handleOffline();
    const second = manager.add([file]);
    expect(second.added).toHaveLength(0);
    expect(second.duplicates).toBe(1);
    expect(records(store)).toHaveLength(1);
  });

  it('rejects files that fail client validation without calling the transport', async () => {
    const transport = vi.fn<UploadTransport>(async () => success());
    const { store, manager } = setup({
      transport,
      detect: async () => undefined,
    });
    manager.add([pngFile('unknown.bin')]);
    const id = records(store)[0]?.id as string;

    await waitUntil(() => status(store, id) === 'rejected');
    expect(store.getState().records[id]?.errorCode).toBe('UNSUPPORTED_TYPE');
    expect(transport).not.toHaveBeenCalled();
  });

  it('enforces the client quota before uploading', async () => {
    const transport = vi.fn<UploadTransport>(async () => success());
    const { store, manager } = setup({
      transport,
      limits: { ...defaultLimits(10), maxFileBytes: 10_000 },
    });
    manager.add([pngFile('large.png', 500)]);
    const id = records(store)[0]?.id as string;
    await waitUntil(() => status(store, id) === 'rejected');
    expect(store.getState().records[id]?.errorCode).toBe('QUOTA_EXCEEDED');
    expect(transport).not.toHaveBeenCalled();
  });
});

describe('UploadTask progress', () => {
  it('throttles store writes but always writes the final value', () => {
    const store = createUploadStore();
    let now = 1000;
    const task = new UploadTask(pngFile('throttle.png'), store, { now: () => now });
    task.progress(10, 100);
    expect(store.getState().records[task.id]?.loaded).toBe(10);

    now = 1050;
    task.progress(20, 100);
    expect(store.getState().records[task.id]?.loaded).toBe(10);

    now = 1200;
    task.progress(30, 100);
    expect(store.getState().records[task.id]?.loaded).toBe(30);

    task.progress(100, 100);
    expect(store.getState().records[task.id]?.progress).toBe(1);
  });

  it('computes speed and ETA from delayed samples', () => {
    const store = createUploadStore();
    let now = 1000;
    const task = new UploadTask(pngFile('speed.png', 2000), store, { now: () => now });
    task.progress(0, 2000);
    now = 1500;
    task.progress(1000, 2000);
    const record = store.getState().records[task.id];
    expect(record?.speedBps).toBeGreaterThan(0);
    expect(record?.etaSeconds).toBeGreaterThan(0);
  });
});
