import { createStore, type StoreApi } from 'zustand/vanilla';

export type UploadStatus =
  | 'queued'
  | 'validating'
  | 'uploading'
  | 'accepted'
  | 'rejected'
  | 'failed'
  | 'retrying'
  | 'paused'
  | 'canceled'
  | 'waiting';

export interface UploadRecord {
  id: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
  status: UploadStatus;
  loaded: number;
  total: number;
  progress: number;
  speedBps?: number;
  etaSeconds?: number;
  attempts: number;
  maxAttempts: number;
  idempotencyKey: string;
  fileId?: string;
  errorCode?: string;
  errorMessage?: string;
  pauseReason?: 'offline' | 'quota' | 'rate-limit';
  nextAttemptAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface UploadStoreState {
  order: string[];
  records: Record<string, UploadRecord>;
  enqueue(record: UploadRecord): void;
  update(id: string, patch: Partial<UploadRecord>): void;
  remove(id: string): void;
  clearFinished(): void;
  nextQueued(): UploadRecord | undefined;
  get(id: string): UploadRecord | undefined;
}

export type UploadStore = StoreApi<UploadStoreState> &
  Pick<UploadStoreState, 'enqueue' | 'update' | 'remove' | 'clearFinished' | 'nextQueued' | 'get'>;

export function createUploadStore(): UploadStore {
  const api = createStore<UploadStoreState>()((set, get) => ({
    order: [],
    records: {},
    enqueue(record) {
      set((state) => ({
        order: state.records[record.id] ? state.order : [record.id, ...state.order],
        records: { ...state.records, [record.id]: record },
      }));
    },
    update(id, patch) {
      set((state) => {
        const current = state.records[id];
        if (!current) return state;
        return { ...state, records: { ...state.records, [id]: { ...current, ...patch } } };
      });
    },
    remove(id) {
      set((state) => {
        if (!state.records[id]) return state;
        const records = { ...state.records };
        delete records[id];
        return { order: state.order.filter((entry) => entry !== id), records };
      });
    },
    clearFinished() {
      set((state) => {
        const records = { ...state.records };
        const order = state.order.filter((id) => {
          const record = records[id];
          if (!record) return false;
          if (record.status === 'accepted' || record.status === 'failed' || record.status === 'rejected' || record.status === 'canceled') {
            delete records[id];
            return false;
          }
          return true;
        });
        return { order, records };
      });
    },
    nextQueued() {
      const state = get();
      for (const id of state.order) {
        const record = state.records[id];
        if (record?.status === 'queued') return record;
      }
      return undefined;
    },
    get(id) {
      return get().records[id];
    },
  }));

  return Object.assign(api, {
    enqueue: (record: UploadRecord) => api.getState().enqueue(record),
    update: (id: string, patch: Partial<UploadRecord>) => api.getState().update(id, patch),
    remove: (id: string) => api.getState().remove(id),
    clearFinished: () => api.getState().clearFinished(),
    nextQueued: () => api.getState().nextQueued(),
    get: (id: string) => api.getState().get(id),
  });
}
