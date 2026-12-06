import type { UploadStore, UploadRecord } from './store';

export const PROGRESS_WRITE_INTERVAL_MS = 100;

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `upload-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export interface UploadTaskOptions {
  now?: () => number;
  fields?: Record<string, string>;
}

export class UploadTask {
  readonly id: string;
  readonly file: File;
  readonly createdAt: number;
  readonly fields: Record<string, string>;
  record: UploadRecord;

  private controller = new AbortController();
  private canceledFlag = false;
  private lastWriteAt = Number.NEGATIVE_INFINITY;
  private lastSampleAt: number;
  private lastLoaded = 0;
  private emaSpeed = 0;
  private readonly now: () => number;
  private readonly store: UploadStore;

  constructor(file: File, store: UploadStore, options: UploadTaskOptions = {}) {
    this.id = newId();
    this.file = file;
    this.store = store;
    this.now = options.now ?? Date.now;
    this.createdAt = this.now();
    this.lastSampleAt = this.createdAt;
    this.fields = options.fields ?? {};

    this.record = {
      id: this.id,
      name: file.name,
      size: file.size,
      type: file.type,
      lastModified: file.lastModified,
      status: 'queued',
      loaded: 0,
      total: file.size,
      progress: 0,
      attempts: 0,
      maxAttempts: 4,
      idempotencyKey: newId(),
      createdAt: this.createdAt,
      updatedAt: this.createdAt,
    };
    store.enqueue(this.record);
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get canceled(): boolean {
    return this.canceledFlag;
  }

  cancel(): void {
    this.canceledFlag = true;
    this.controller.abort();
  }

  reset(): void {
    this.canceledFlag = false;
    this.controller = new AbortController();
  }

  set(patch: Partial<UploadRecord>): void {
    this.record = { ...this.record, ...patch, updatedAt: this.now() };
    this.store.update(this.id, this.record);
  }

  progress(loaded: number, total: number): void {
    const now = this.now();
    const clampedTotal = Math.max(1, total || this.file.size);
    const clampedLoaded = Math.max(0, Math.min(loaded, clampedTotal));

    const elapsed = now - this.lastSampleAt;
    if (elapsed >= 250) {
      const instant = ((clampedLoaded - this.lastLoaded) / elapsed) * 1000;
      this.emaSpeed = this.emaSpeed > 0 ? 0.3 * instant + 0.7 * this.emaSpeed : instant;
      this.lastSampleAt = now;
      this.lastLoaded = clampedLoaded;
    }

    const speedBps = this.emaSpeed > 0 ? this.emaSpeed : undefined;
    const etaSeconds =
      speedBps && clampedLoaded < clampedTotal ? (clampedTotal - clampedLoaded) / speedBps : undefined;
    const progress = clampedLoaded / clampedTotal;

    // Throttle store writes; always write the final progress value.
    if (now - this.lastWriteAt < PROGRESS_WRITE_INTERVAL_MS && clampedLoaded < clampedTotal) return;
    this.lastWriteAt = now;
    this.set({ loaded: clampedLoaded, total: clampedTotal, progress, speedBps, etaSeconds });
  }
}
