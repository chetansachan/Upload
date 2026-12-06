import type { UploadLimits } from './limits';
import { defaultLimits } from './limits';
import type { UploadRecord, UploadStore } from './store';
import { UploadTask } from './UploadTask';
import { validateFile, type Detector } from './validate';
import type { XhrUploadResult } from './xhrUpload';

export type TransportResult = XhrUploadResult;

export interface UploadTransportArgs {
  task: UploadTask;
  signal: AbortSignal;
  onProgress: (loaded: number, total: number) => void;
}

export type UploadTransport = (args: UploadTransportArgs) => Promise<TransportResult>;

export interface UploadEvents {
  onAccepted?(record: UploadRecord): void;
  onTerminal?(record: UploadRecord): void;
  onQuotaExceeded?(record: UploadRecord): void;
  onAuthExpired?(): void;
}

export interface UploadManagerOptions {
  store: UploadStore;
  transport: UploadTransport;
  getLimits?: () => UploadLimits;
  refreshSession?: () => Promise<boolean>;
  concurrency?: number;
  maxAttempts?: number;
  detect?: Detector;
  delay?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
  events?: UploadEvents;
}

export interface UploadOptions {
  callbackUrl?: string;
  tasks?: string;
}

export interface AddResult {
  added: UploadRecord[];
  duplicates: number;
  skipped: number;
}

const PERMANENT_CODES = new Set([
  'FILE_TOO_LARGE',
  'UNSUPPORTED_TYPE',
  'UNSUPPORTED_MEDIA_TYPE',
  'TYPE_MISMATCH',
  'MIME_MISMATCH',
  'EMPTY_FILE',
  'QUOTA_EXCEEDED',
  'IDEMPOTENCY_KEY_REUSED',
  'INVALID_MULTIPART',
  'NO_FILE',
]);

const NON_TERMINAL: ReadonlySet<UploadRecord['status']> = new Set([
  'queued',
  'validating',
  'uploading',
  'retrying',
  'paused',
  'waiting',
  'accepted',
]);

function dedupeKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export class UploadManager {
  private readonly store: UploadStore;
  private readonly transport: UploadTransport;
  private readonly getLimits: () => UploadLimits;
  private readonly refreshSession?: () => Promise<boolean>;
  private readonly concurrency: number;
  private readonly maxAttempts: number;
  private readonly detect?: Detector;
  private readonly delay: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;

  private readonly active = new Set<string>();
  private readonly tasks = new Map<string, UploadTask>();
  private offline = false;
  private pausedReason: 'quota' | undefined;

  events?: UploadEvents;

  constructor(options: UploadManagerOptions) {
    this.store = options.store;
    this.transport = options.transport;
    this.getLimits = options.getLimits ?? (() => defaultLimits());
    this.refreshSession = options.refreshSession;
    this.concurrency = Math.max(1, options.concurrency ?? 3);
    this.maxAttempts = Math.max(1, options.maxAttempts ?? 4);
    this.detect = options.detect;
    this.delay = options.delay ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.events = options.events;
  }

  setEvents(events: UploadEvents | undefined): void {
    this.events = events;
  }

  add(files: File[], options: UploadOptions = {}): AddResult {
    const added: UploadRecord[] = [];
    let duplicates = 0;
    let skipped = 0;

    const existing = new Set(
      Object.values(this.store.getState().records)
        .filter((record) => NON_TERMINAL.has(record.status))
        .map((record) => `${record.name}:${record.size}:${record.lastModified}`),
    );
    const batch = new Set<string>();
    const fields: Record<string, string> = {};
    if (options.callbackUrl) fields.callbackUrl = options.callbackUrl;
    if (options.tasks) fields.tasks = options.tasks;

    for (const file of files) {
      if (added.length >= 100) {
        skipped += 1;
        continue;
      }
      const key = dedupeKey(file);
      if (batch.has(key) || existing.has(key)) {
        duplicates += 1;
        continue;
      }
      batch.add(key);
      const task = new UploadTask(file, this.store, { now: this.now, fields });
      this.tasks.set(task.id, task);
      added.push(task.record);
    }

    this.pump();
    return { added, duplicates, skipped };
  }

  cancel(id: string): void {
    const record = this.store.get(id);
    if (!record || record.status === 'accepted') return;
    const task = this.tasks.get(id);
    task?.cancel();
    this.store.update(id, { status: 'canceled', pauseReason: undefined });
    const updated = this.store.get(id);
    if (updated) this.events?.onTerminal?.(updated);
  }

  retry(id: string): void {
    const record = this.store.get(id);
    if (!record || record.status === 'accepted') return;
    const task = this.tasks.get(id);
    if (!task) {
      this.store.update(id, {
        status: 'failed',
        errorCode: 'FILE_UNAVAILABLE',
        errorMessage: 'The original file is no longer available. Choose it again.',
      });
      return;
    }
    task.reset();
    this.store.update(id, {
      status: 'queued',
      attempts: 0,
      loaded: 0,
      progress: 0,
      speedBps: undefined,
      etaSeconds: undefined,
      errorCode: undefined,
      errorMessage: undefined,
      pauseReason: undefined,
      nextAttemptAt: undefined,
    });
    this.pausedReason = undefined;
    this.pump();
  }

  remove(id: string): void {
    this.tasks.delete(id);
    this.store.remove(id);
  }

  clearFinished(): void {
    const state = this.store.getState();
    for (const id of state.order) {
      const record = state.records[id];
      if (
        record &&
        (record.status === 'failed' ||
          record.status === 'rejected' ||
          record.status === 'canceled' ||
          record.status === 'accepted')
      ) {
        this.tasks.delete(id);
      }
    }
    this.store.clearFinished();
  }

  handleOffline(): void {
    this.offline = true;
    const state = this.store.getState();
    for (const id of state.order) {
      const record = state.records[id];
      if (!record) continue;
      if (record.status === 'queued' || record.status === 'retrying' || record.status === 'uploading') {
        this.tasks.get(id)?.cancel();
        this.store.update(id, { status: 'paused', pauseReason: 'offline' });
      }
    }
  }

  handleOnline(): void {
    this.offline = false;
    const state = this.store.getState();
    for (const id of state.order) {
      const record = state.records[id];
      if (record?.status === 'paused' && record.pauseReason === 'offline') {
        this.tasks.get(id)?.reset();
        this.store.update(id, { status: 'queued', pauseReason: undefined });
      }
    }
    this.pump();
  }

  resumePaused(): void {
    this.pausedReason = undefined;
    const state = this.store.getState();
    for (const id of state.order) {
      const record = state.records[id];
      if (record?.status === 'paused') {
        this.tasks.get(id)?.reset();
        this.store.update(id, { status: 'queued', pauseReason: undefined });
      }
    }
    this.pump();
  }

  get isOffline(): boolean {
    return this.offline;
  }

  getFile(id: string): File | undefined {
    return this.tasks.get(id)?.file;
  }

  private pauseQueued(reason: 'quota' | 'offline'): void {
    if (reason === 'quota') this.pausedReason = 'quota';
    const state = this.store.getState();
    for (const id of state.order) {
      const record = state.records[id];
      if (record && (record.status === 'queued' || record.status === 'retrying')) {
        this.store.update(id, { status: 'paused', pauseReason: reason });
      }
    }
  }

  private pauseTask(task: UploadTask, reason: 'offline' | 'quota'): void {
    task.set({ status: 'paused', pauseReason: reason });
    this.store.update(task.id, { status: 'paused', pauseReason: reason });
  }

  private rejected(task: UploadTask, code: string, message: string): void {
    task.set({ status: 'rejected', errorCode: code, errorMessage: message });
    this.store.update(task.id, { status: 'rejected', errorCode: code, errorMessage: message });
    const record = this.store.get(task.id);
    if (record) this.events?.onTerminal?.(record);
  }

  private failed(task: UploadTask, code: string, message: string): void {
    task.set({ status: 'failed', errorCode: code, errorMessage: message });
    this.store.update(task.id, { status: 'failed', errorCode: code, errorMessage: message });
    const record = this.store.get(task.id);
    if (record) this.events?.onTerminal?.(record);
  }

  private pump(): void {
    if (this.offline || this.pausedReason) return;
    while (this.active.size < this.concurrency) {
      const next = this.store.nextQueued();
      if (!next) return;
      const task = this.tasks.get(next.id);
      if (!task) {
        this.store.update(next.id, {
          status: 'failed',
          errorCode: 'FILE_UNAVAILABLE',
          errorMessage: 'The original file is no longer available. Choose it again.',
        });
        continue;
      }
      this.active.add(task.id);
      void this.run(task)
        .catch((error: unknown) => {
          this.failed(task, 'UPLOAD_FAILED', error instanceof Error ? error.message : String(error));
        })
        .finally(() => {
          this.active.delete(task.id);
          this.pump();
        });
    }
  }

  private backoff(attempt: number): number {
    const base = Math.min(4000, 250 * 2 ** Math.max(0, attempt - 1));
    return Math.round(base * (0.8 + this.random() * 0.4));
  }

  private async run(task: UploadTask): Promise<void> {
    task.set({ status: 'validating' });
    const validation = await validateFile({
      file: task.file,
      limits: this.getLimits(),
      ...(this.detect ? { detect: this.detect } : {}),
    });

    if (!validation.ok) {
      this.rejected(task, validation.code, validation.message);
      return;
    }

    task.set({ status: 'uploading', attempts: 0, errorCode: undefined, errorMessage: undefined });
    this.store.update(task.id, { status: 'uploading' });

    let attempt = 0;
    let refreshed = false;

    while (!task.canceled) {
      if (this.offline) {
        this.pauseTask(task, 'offline');
        return;
      }

      attempt += 1;
      task.set({ attempts: attempt, nextAttemptAt: undefined });
      this.store.update(task.id, { attempts: attempt, status: 'uploading' });

      const result = await this.transport({
        task,
        signal: task.signal,
        onProgress: (loaded, total) => task.progress(loaded, total),
      });

      if (result.ok) {
        task.set({
          status: 'accepted',
          fileId: result.fileId,
          loaded: task.record.total,
          progress: 1,
          speedBps: undefined,
          etaSeconds: undefined,
          errorCode: undefined,
          errorMessage: undefined,
        });
        this.store.update(task.id, {
          status: 'accepted',
          fileId: result.fileId,
          loaded: task.record.total,
          progress: 1,
          speedBps: undefined,
          etaSeconds: undefined,
          errorCode: undefined,
          errorMessage: undefined,
        });
        const record = this.store.get(task.id);
        if (record) this.events?.onAccepted?.(record);
        this.tasks.delete(task.id);
        return;
      }

      if (result.kind === 'canceled') {
        if (this.offline) {
          this.pauseTask(task, 'offline');
        } else {
          task.set({ status: 'canceled' });
          this.store.update(task.id, { status: 'canceled' });
          const record = this.store.get(task.id);
          if (record) this.events?.onTerminal?.(record);
        }
        return;
      }

      const code = result.problem?.code ?? (result.kind === 'network' ? 'NETWORK_ERROR' : 'UPLOAD_FAILED');

      if (result.status === 401 && !refreshed && this.refreshSession) {
        refreshed = true;
        const refreshedOk = await this.refreshSession();
        if (refreshedOk) {
          attempt -= 1;
          continue;
        }
        this.failed(task, 'UNAUTHORIZED', 'Your session expired. Sign in again.');
        this.events?.onAuthExpired?.();
        return;
      }

      if (result.status === 403 && code === 'QUOTA_EXCEEDED') {
        this.failed(
          task,
          code,
          result.problem?.detail ?? 'Not enough storage for this file. Manage storage to free space.',
        );
        this.events?.onQuotaExceeded?.(task.record);
        this.pauseQueued('quota');
        return;
      }

      const status = result.status;
      const permanent =
        PERMANENT_CODES.has(code) ||
        (status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429);

      if (permanent) {
        this.rejected(task, code, result.problem?.detail ?? 'This file could not be uploaded.');
        return;
      }

      if (attempt >= this.maxAttempts) {
        this.failed(task, code, result.problem?.detail ?? 'Upload failed after several attempts.');
        return;
      }

      const waitMs =
        result.retryAfterSeconds !== undefined ? result.retryAfterSeconds * 1000 : this.backoff(attempt);
      task.set({
        status: 'retrying',
        errorCode: code,
        errorMessage: result.problem?.detail ?? 'Retrying upload…',
        nextAttemptAt: this.now() + waitMs,
      });
      this.store.update(task.id, {
        status: 'retrying',
        errorCode: code,
        errorMessage: result.problem?.detail ?? 'Retrying upload…',
        nextAttemptAt: this.now() + waitMs,
      });

      await this.delay(waitMs);

      if (task.canceled) {
        task.set({ status: 'canceled' });
        this.store.update(task.id, { status: 'canceled' });
        const record = this.store.get(task.id);
        if (record) this.events?.onTerminal?.(record);
        return;
      }
      if (this.offline) {
        this.pauseTask(task, 'offline');
        return;
      }
      if (this.pausedReason) {
        this.pauseTask(task, 'quota');
        return;
      }
    }

    task.set({ status: 'canceled' });
    this.store.update(task.id, { status: 'canceled' });
  }
}
