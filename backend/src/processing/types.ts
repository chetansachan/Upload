import type { TSchema } from '@sinclair/typebox';
import type { Logger } from 'pino';
import type { AppConfig } from '../config/env';
import type { Db } from '../db/client';
import type { FileRow, JobRow } from '../db/types';
import type { StorageKey } from '../storage/keys';
import type { StorageDriver } from '../storage/types';

export type TaskName = 'scan' | 'inspect' | 'thumbnail' | 'compress' | 'pdf_info' | 'pdf_text' | 'pdf_preview';
export type TaskQueue = 'image' | 'pdf' | 'scan';

export interface TaskContext {
  db: Db;
  storage: StorageDriver;
  config: AppConfig;
  file: FileRow;
  job: JobRow;
  logger?: Logger;
}

export interface ArtifactInput {
  kind: string;
  variant: string;
  storageKey: StorageKey;
  mime: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  checksum?: string;
}

export interface TaskResult {
  artifacts?: ArtifactInput[];
  fileMetadata?: Record<string, unknown>;
}

export interface TaskDefinition<P = unknown> {
  queue: TaskQueue;
  params: TSchema;
  retry: { attempts: number; baseDelayMs: number };
  timeoutMs: number;
  handler: (ctx: TaskContext, params: P, signal: AbortSignal) => Promise<TaskResult>;
}
