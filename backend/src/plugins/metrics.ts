import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client';
import type { AppConfig } from '../config/env';

export interface Metrics {
  registry: Registry;
  uploads: Counter<'status'>;
  uploadBytes: Counter;
  uploadDuration: Histogram;
  jobRuns: Counter<'task' | 'status'>;
  jobDuration: Histogram<'task'>;
  webhookDeliveries: Counter<'status'>;
  quotaRejections: Counter;
}

export function createMetrics(config: AppConfig): Metrics {
  const registry = new Registry();
  registry.setDefaultLabels({ service: 'file-service', env: config.NODE_ENV });
  if (config.NODE_ENV !== 'test') {
    collectDefaultMetrics({ register: registry });
  }

  const uploads = new Counter({
    name: 'file_uploads_total',
    help: 'Upload attempts by outcome',
    labelNames: ['status'] as const,
    registers: [registry],
  });
  const uploadBytes = new Counter({
    name: 'file_upload_bytes_total',
    help: 'Total bytes accepted by the upload pipeline',
    registers: [registry],
  });
  const uploadDuration = new Histogram({
    name: 'file_upload_duration_seconds',
    help: 'Upload pipeline duration',
    buckets: [0.05, 0.1, 0.5, 1, 5, 15, 60],
    registers: [registry],
  });
  const jobRuns = new Counter({
    name: 'file_jobs_total',
    help: 'Task executions by task and outcome',
    labelNames: ['task', 'status'] as const,
    registers: [registry],
  });
  const jobDuration = new Histogram({
    name: 'file_job_duration_seconds',
    help: 'Task duration by task',
    labelNames: ['task'] as const,
    buckets: [0.1, 0.5, 1, 5, 15, 60, 300],
    registers: [registry],
  });
  const webhookDeliveries = new Counter({
    name: 'file_webhook_deliveries_total',
    help: 'Webhook delivery attempts by outcome',
    labelNames: ['status'] as const,
    registers: [registry],
  });
  const quotaRejections = new Counter({
    name: 'file_quota_rejections_total',
    help: 'Uploads rejected because the storage quota was exhausted',
    registers: [registry],
  });

  return { registry, uploads, uploadBytes, uploadDuration, jobRuns, jobDuration, webhookDeliveries, quotaRejections };
}
