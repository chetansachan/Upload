import { sql } from 'kysely';
import { Worker, UnrecoverableError, type Job } from 'bullmq';
import { Value } from '@sinclair/typebox/value';
import type { Logger } from 'pino';
import type { AppConfig } from '../config/env';
import type { Db } from '../db/client';
import type { StorageDriver } from '../storage/types';
import type { QueueBundle, TaskJobData, WebhookJobData, DeliveryJobData } from './queues';
import { redisOptions } from './connection';
import { getTaskDefinition } from '../processing/registry';
import { ProcessingError } from '../shared/errors';
import { classifyError, errorCode, errorMessage } from '../shared/retry';
import { addMilliseconds } from '../shared/clock';
import type { TaskResult } from '../processing/types';
import {
  claimJob,
  getJob,
  insertDeadLetter,
  markJobDone,
  markJobFailed,
  rescheduleJob,
  upsertArtifacts,
} from '../modules/jobs/repo';
import { sweepFileStatus } from '../modules/jobs/aggregation';
import { enqueueWebhookEvent } from './producers';
import { deliverWebhook, dispatchEvent } from '../modules/webhooks/dispatcher';
import { runSweep } from '../modules/jobs/sweeper';
import type { Metrics } from '../plugins/metrics';

export interface WorkerDeps {
  db: Db;
  storage: StorageDriver;
  config: AppConfig;
  queues: QueueBundle;
  logger: Logger;
  metrics?: Metrics;
}

export interface WorkerBundle {
  workers: Worker[];
  close: () => Promise<void>;
}

export function startWorkers(deps: WorkerDeps): WorkerBundle {
  const connection = redisOptions(deps.config.REDIS_URL);

  const image = new Worker<TaskJobData>('image', (job) => handleTaskJob(deps, job), {
    connection,
    concurrency: deps.config.CONCURRENCY_IMAGE,
  });
  const pdf = new Worker<TaskJobData>('pdf', (job) => handleTaskJob(deps, job), {
    connection,
    concurrency: deps.config.CONCURRENCY_PDF,
  });
  const scan = new Worker<TaskJobData>('scan', (job) => handleTaskJob(deps, job), {
    connection,
    concurrency: deps.config.CONCURRENCY_SCAN,
  });
  const webhook = new Worker<WebhookJobData>('webhook', (job) => handleWebhookJob(deps, job), {
    connection,
    concurrency: deps.config.CONCURRENCY_WEBHOOK,
  });
  const maintenance = new Worker('maintenance', async () => runSweep(deps), {
    connection,
    concurrency: 1,
  });

  const workers = [image, pdf, scan, webhook, maintenance];
  for (const worker of workers) {
    worker.on('failed', (job, error) => {
      deps.logger.warn({ queue: worker.name, jobId: job?.id, err: error }, 'Job failed');
    });
    worker.on('error', (error) => {
      deps.logger.error({ queue: worker.name, err: error }, 'Worker error');
    });
    worker.on('stalled', (jobId) => {
      deps.logger.warn({ queue: worker.name, jobId }, 'Job stalled and will be retried');
    });
  }

  return {
    workers,
    async close() {
      await Promise.all(workers.map((worker) => worker.close()));
    },
  };
}

async function handleTaskJob(deps: WorkerDeps, job: Job<TaskJobData>): Promise<unknown> {
  const data = job.data;
  if (!data?.taskId) return { skipped: true };

  const row = await getJob(deps.db, data.taskId);
  if (!row) return { skipped: true };
  if (row.status === 'done' || row.status === 'failed' || row.status === 'cancelled') {
    return { skipped: true, reason: 'terminal' };
  }

  const definition = getTaskDefinition(row.task);
  if (!definition) {
    await failJob(deps, row, new ProcessingError('UNKNOWN_TASK', `Unknown task ${row.task}`, true), job);
    return { skipped: true };
  }

  const claimed = await claimJob(deps.db, row.id);
  if (!claimed) {
    // Duplicate delivery or another worker owns the job.
    return { skipped: true, reason: 'not-claimable' };
  }

  const file = await deps.db
    .selectFrom('files')
    .selectAll()
    .where('id', '=', claimed.file_id)
    .executeTakeFirst();
  if (!file || file.status === 'deleted') {
    await markJobFailed(deps.db, claimed.id, 'FILE_DELETED', 'File no longer exists');
    return { skipped: true };
  }

  if (!Value.Check(definition.params, claimed.params)) {
    await failJob(
      deps,
      claimed,
      new ProcessingError('INVALID_TASK_PARAMS', 'Task parameters failed validation', true),
      job,
    );
    return { skipped: true };
  }

  if (claimed.task !== 'scan' && file.scan_status !== 'clean' && file.scan_status !== 'skipped') {
    if (file.scan_status === 'infected') {
      await failJob(deps, claimed, new ProcessingError('SCAN_INFECTED', 'File is infected', true), job);
      return { skipped: true };
    }
    if (file.scan_status === 'error') {
      await failJob(deps, claimed, new ProcessingError('SCAN_FAILED', 'Virus scan failed', true), job);
      return { skipped: true };
    }
    await failJob(deps, claimed, new ProcessingError('SCAN_PENDING', 'Waiting for virus scan', false), job);
    return { skipped: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), definition.timeoutMs);
  const startedAt = Date.now();

  try {
    const result = await definition.handler(
      { db: deps.db, storage: deps.storage, config: deps.config, file, job: claimed, logger: deps.logger },
      claimed.params,
      controller.signal,
    );
    await completeJob(deps, claimed, result);
    deps.metrics?.jobRuns.inc({ task: claimed.task, status: 'done' });
    deps.metrics?.jobDuration.observe({ task: claimed.task }, (Date.now() - startedAt) / 1000);
    return { ok: true };
  } catch (error) {
    deps.metrics?.jobRuns.inc({ task: claimed.task, status: 'failed' });
    deps.metrics?.jobDuration.observe({ task: claimed.task }, (Date.now() - startedAt) / 1000);
    await failJob(deps, claimed, error, job);
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

async function completeJob(
  deps: WorkerDeps,
  jobRow: { id: string; file_id: string; task: string },
  result: TaskResult,
): Promise<void> {
  const event = await deps.db.transaction().execute(async (tx) => {
    if (result.artifacts?.length) {
      await upsertArtifacts(tx, jobRow.file_id, jobRow.id, result.artifacts);
    }
    if (result.fileMetadata) {
      await tx
        .updateTable('files')
        .set({ metadata: sql`metadata || ${JSON.stringify(result.fileMetadata)}::jsonb` })
        .where('id', '=', jobRow.file_id)
        .execute();
    }
    await markJobDone(tx, jobRow.id);
    const swept = await sweepFileStatus(tx, jobRow.file_id);
    return swept.event;
  });

  if (event) {
    await enqueueWebhookEvent(deps.queues, event.id, deps.config.WEBHOOK_RETRY_BASE_MS).catch((error) => {
      deps.logger.warn({ err: error, eventId: event.id }, 'Failed to enqueue webhook event; sweeper will retry');
    });
  }
}

async function failJob(
  deps: WorkerDeps,
  jobRow: { id: string; file_id: string; task: string; params?: Record<string, unknown> },
  error: unknown,
  bullJob: Job<TaskJobData>,
): Promise<never> {
  const failureClass = classifyError(error);
  const attempt = (bullJob.attemptsMade ?? 0) + 1;
  const maxAttempts = bullJob.opts.attempts ?? 1;
  const permanent = failureClass === 'permanent';
  const exhausted = attempt >= maxAttempts;
  const code = errorCode(error);
  const message = errorMessage(error);

  if (permanent || exhausted) {
    await markJobFailed(deps.db, jobRow.id, code, message);
    if (jobRow.task === 'scan') {
      await deps.db
        .updateTable('files')
        .set({ scan_status: 'error' })
        .where('id', '=', jobRow.file_id)
        .where('scan_status', '=', 'pending')
        .execute()
        .catch(() => undefined);
    }
    await insertDeadLetter(
      deps.db,
      {
        id: jobRow.id,
        file_id: jobRow.file_id,
        task: jobRow.task,
        params: jobRow.params ?? {},
      },
      code,
      message,
    ).catch((insertError) => {
      deps.logger.warn({ err: insertError, jobId: jobRow.id }, 'Failed to record dead letter');
    });

    try {
      const event = await deps.db.transaction().execute(async (tx) => {
        const swept = await sweepFileStatus(tx, jobRow.file_id);
        return swept.event;
      });
      if (event) {
        await enqueueWebhookEvent(deps.queues, event.id, deps.config.WEBHOOK_RETRY_BASE_MS).catch(() => undefined);
      }
    } catch (sweepError) {
      deps.logger.error({ err: sweepError, jobId: jobRow.id }, 'Failed to finalize file after task failure');
    }

    throw new UnrecoverableError(message);
  }

  const delayMs = 2000 * Math.max(1, attempt);
  await rescheduleJob(deps.db, jobRow.id, code, message, addMilliseconds(new Date(), delayMs));
  throw error instanceof Error ? error : new Error(String(error));
}

async function handleWebhookJob(deps: WorkerDeps, job: Job<WebhookJobData>): Promise<unknown> {
  if (job.name === 'dispatch') {
    return dispatchEvent(
      { db: deps.db, config: deps.config, queues: deps.queues, logger: deps.logger, metrics: deps.metrics },
      (job.data as { eventId: string }).eventId,
    );
  }
  if (job.name === 'deliver') {
    await deliverWebhook(
      { db: deps.db, config: deps.config, queues: deps.queues, logger: deps.logger, metrics: deps.metrics },
      job as Job<DeliveryJobData>,
    );
    return { ok: true };
  }
  return { skipped: true };
}
