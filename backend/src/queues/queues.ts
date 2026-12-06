import { Queue } from 'bullmq';
import type { Redis } from 'ioredis';
import type { TaskName } from '../processing/types';
import { taskQueueOf } from '../modules/jobs/repo';

export type QueueName = 'image' | 'pdf' | 'scan' | 'webhook' | 'maintenance';

export interface TaskJobData {
  taskId: string;
  fileId: string;
  task: TaskName;
}

export interface WebhookEventJobData {
  eventId: string;
}

export interface DeliveryJobData {
  deliveryId: string;
  eventId: string;
}

export interface MaintenanceJobData {
  sweep: true;
}

export type WebhookJobData = WebhookEventJobData | DeliveryJobData;
export type TaskQueue = Queue<TaskJobData, unknown, string>;

export interface QueueBundle {
  image: TaskQueue;
  pdf: TaskQueue;
  scan: TaskQueue;
  webhook: Queue<WebhookJobData, unknown, string>;
  maintenance: Queue<MaintenanceJobData, unknown, string>;
  forTask(task: TaskName): TaskQueue;
  close(): Promise<void>;
}

const DEFAULT_JOB_OPTIONS = {
  removeOnComplete: { age: 3600, count: 1000 },
  removeOnFail: { age: 86_400 },
};

export function createQueues(connection: Redis): QueueBundle {
  const options = { connection, defaultJobOptions: DEFAULT_JOB_OPTIONS };
  const image = new Queue<TaskJobData, unknown, string>('image', options);
  const pdf = new Queue<TaskJobData, unknown, string>('pdf', options);
  const scan = new Queue<TaskJobData, unknown, string>('scan', options);
  const webhook = new Queue<WebhookJobData, unknown, string>('webhook', options);
  const maintenance = new Queue<MaintenanceJobData, unknown, string>('maintenance', options);

  return {
    image,
    pdf,
    scan,
    webhook,
    maintenance,
    forTask(task: TaskName): TaskQueue {
      const queue = taskQueueOf(task);
      return queue === 'scan' ? scan : queue === 'pdf' ? pdf : image;
    },
    async close() {
      await Promise.all([image.close(), pdf.close(), scan.close(), webhook.close(), maintenance.close()]);
    },
  };
}
