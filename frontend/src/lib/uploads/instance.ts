import { getAccessToken, refreshSession } from '../api/auth';
import { defaultLimits, type UploadLimits } from './limits';
import { createUploadStore } from './store';
import { UploadManager } from './UploadManager';
import { xhrUpload } from './xhrUpload';

export const uploadStore = createUploadStore();

let limits: UploadLimits = defaultLimits();

export function setUploadLimits(next: UploadLimits): void {
  limits = next;
}

export function getUploadLimits(): UploadLimits {
  return limits;
}

export const uploadManager = new UploadManager({
  store: uploadStore,
  getLimits: () => limits,
  refreshSession,
  transport: ({ task, signal, onProgress }) =>
    xhrUpload({
      file: task.file,
      fields: task.fields,
      query: { callbackUrl: task.fields.callbackUrl, tasks: task.fields.tasks },
      idempotencyKey: task.record.idempotencyKey,
      accessToken: getAccessToken(),
      signal,
      onProgress,
    }),
});
