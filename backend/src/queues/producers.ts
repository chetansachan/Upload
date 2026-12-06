import type { JobRow } from '../db/types';
import { getTaskDefinition } from '../processing/registry';
import type { TaskName } from '../processing/types';
import type { QueueBundle } from './queues';

export async function enqueueTask(queues: QueueBundle, job: JobRow): Promise<void> {
  const definition = getTaskDefinition(job.task);
  if (!definition) return;
  const queue = queues.forTask(job.task as TaskName);

  // Failed/completed BullMQ jobs are retained for inspection. Re-adding the
  // same jobId is a no-op, which would silently break reprocess, admin retry
  // and sweeper re-enqueue. Remove a terminal job first so the DB can win.
  const existing = await queue.getJob(job.id);
  if (existing) {
    const state = await existing.getState();
    if (state === 'completed' || state === 'failed') {
      await existing.remove().catch(() => undefined);
    }
  }

  await queue.add(
    job.task,
    { taskId: job.id, fileId: job.file_id, task: job.task as TaskName },
    {
      jobId: job.id,
      attempts: definition.retry.attempts,
      backoff: { type: 'exponential', delay: definition.retry.baseDelayMs },
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 86_400 },
    },
  );
}

export async function enqueueWebhookEvent(
  queues: QueueBundle,
  eventId: string,
  baseDelayMs = 2000,
): Promise<void> {
  await queues.webhook.add(
    'dispatch',
    { eventId },
    {
      jobId: `wh-${eventId}`,
      attempts: 5,
      backoff: { type: 'exponential', delay: baseDelayMs },
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 86_400 },
    },
  );
}

export async function enqueueDelivery(
  queues: QueueBundle,
  deliveryId: string,
  eventId: string,
  attempt: number,
  options: { attempts: number; baseDelayMs: number },
): Promise<void> {
  await queues.webhook.add(
    'deliver',
    { deliveryId, eventId },
    {
      jobId: `dl-${deliveryId}-${attempt}`,
      attempts: options.attempts,
      backoff: { type: 'exponential', delay: options.baseDelayMs },
      removeOnComplete: { age: 3600, count: 1000 },
      removeOnFail: { age: 86_400 },
    },
  );
}

export async function scheduleMaintenanceSweep(queues: QueueBundle, intervalMs: number): Promise<void> {
  await queues.maintenance.add(
    'sweep',
    { sweep: true },
    {
      repeat: { every: intervalMs },
      removeOnComplete: { age: 3600, count: 100 },
      removeOnFail: { age: 86_400 },
    },
  );
}
