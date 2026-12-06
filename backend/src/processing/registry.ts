import { Type } from '@sinclair/typebox';
import { TASK_RETRY, TASK_TIMEOUT_MS } from '../config/limits';
import { inspectImage } from './image/metadata';
import { compressImage } from './image/compress';
import { thumbnailImage } from './image/thumbnails';
import { pdfInfoTask } from './pdf/info';
import { pdfPreviewTask } from './pdf/preview';
import { pdfTextTask } from './pdf/text';
import { scanFile } from './scan/handler';
import type { TaskDefinition, TaskName } from './types';

const empty = Type.Object({}, { additionalProperties: false });

const thumbnailParams = Type.Object(
  {
    widths: Type.Optional(Type.Array(Type.Integer({ minimum: 16, maximum: 4096 }), { maxItems: 8 })),
  },
  { additionalProperties: false },
);

export const taskRegistry: Record<TaskName, TaskDefinition<any>> = {
  scan: {
    queue: 'scan',
    params: empty,
    retry: TASK_RETRY.scan ?? { attempts: 3, baseDelayMs: 2000 },
    timeoutMs: TASK_TIMEOUT_MS.scan ?? 60_000,
    handler: scanFile,
  },
  inspect: {
    queue: 'image',
    params: empty,
    retry: TASK_RETRY.inspect ?? { attempts: 4, baseDelayMs: 1000 },
    timeoutMs: TASK_TIMEOUT_MS.inspect ?? 60_000,
    handler: inspectImage,
  },
  thumbnail: {
    queue: 'image',
    params: thumbnailParams,
    retry: TASK_RETRY.thumbnail ?? { attempts: 4, baseDelayMs: 2000 },
    timeoutMs: TASK_TIMEOUT_MS.thumbnail ?? 120_000,
    handler: thumbnailImage,
  },
  compress: {
    queue: 'image',
    params: empty,
    retry: TASK_RETRY.compress ?? { attempts: 4, baseDelayMs: 2000 },
    timeoutMs: TASK_TIMEOUT_MS.compress ?? 120_000,
    handler: compressImage,
  },
  pdf_info: {
    queue: 'pdf',
    params: empty,
    retry: TASK_RETRY.pdf_info ?? { attempts: 3, baseDelayMs: 2000 },
    timeoutMs: TASK_TIMEOUT_MS.pdf_info ?? 30_000,
    handler: pdfInfoTask,
  },
  pdf_text: {
    queue: 'pdf',
    params: empty,
    retry: TASK_RETRY.pdf_text ?? { attempts: 3, baseDelayMs: 2000 },
    timeoutMs: TASK_TIMEOUT_MS.pdf_text ?? 60_000,
    handler: pdfTextTask,
  },
  pdf_preview: {
    queue: 'pdf',
    params: empty,
    retry: TASK_RETRY.pdf_preview ?? { attempts: 3, baseDelayMs: 2000 },
    timeoutMs: TASK_TIMEOUT_MS.pdf_preview ?? 60_000,
    handler: pdfPreviewTask,
  },
};

export const TASK_NAMES = Object.keys(taskRegistry) as TaskName[];

export function isTaskName(value: string): value is TaskName {
  return Object.prototype.hasOwnProperty.call(taskRegistry, value);
}

export function getTaskDefinition(name: string): TaskDefinition<any> | null {
  return isTaskName(name) ? taskRegistry[name] : null;
}
