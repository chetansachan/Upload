import type { FileDetail, Job, JobStatus, ScanStatus } from '../api/types';
import { isRetryableError, taskDescription, taskLabel } from './taskMeta';

export type PipelineNodeStatus = 'pending' | 'processing' | 'retrying' | 'done' | 'failed' | 'skipped' | 'canceled';

export interface PipelineNode {
  id: string;
  label: string;
  task: string | null;
  status: PipelineNodeStatus;
  attempts: number;
  maxAttempts: number;
  errorCode?: string | null;
  errorMessage?: string | null;
  nextRetryAt?: string | null;
  description: string;
  retryable: boolean;
}

export interface PipelineEdge {
  from: string;
  to: string;
}

export interface PipelineGraph {
  nodes: PipelineNode[];
  edges: PipelineEdge[];
  summary: {
    total: number;
    done: number;
    failed: number;
    active: number;
    percent: number;
    hasFailure: boolean;
    retryable: boolean;
  };
}

function mapJobStatus(job: Job): PipelineNodeStatus {
  if (job.status === 'done') return 'done';
  if (job.status === 'failed') return 'failed';
  if (job.status === 'cancelled') return 'canceled';
  if (job.status === 'processing') return 'processing';
  if (job.status === 'pending' && job.nextRetryAt) return 'retrying';
  return 'pending';
}

function jobNode(job: Job): PipelineNode {
  return {
    id: job.task,
    label: taskLabel(job.task),
    task: job.task,
    status: mapJobStatus(job),
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    nextRetryAt: job.nextRetryAt,
    description: taskDescription(job.task),
    retryable: isRetryableError(job.errorCode),
  };
}

function skippedNode(task: string): PipelineNode {
  return {
    id: task,
    label: taskLabel(task),
    task,
    status: 'skipped',
    attempts: 0,
    maxAttempts: 1,
    errorCode: null,
    errorMessage: null,
    nextRetryAt: null,
    description: `${taskLabel(task)} was not requested for this file.`,
    retryable: false,
  };
}

function scanNode(jobs: Job[], scanStatus: ScanStatus): PipelineNode {
  const job = jobs.find((candidate) => candidate.task === 'scan');
  if (job) return jobNode(job);
  const status: PipelineNodeStatus = scanStatus === 'clean' ? 'done' : scanStatus === 'skipped' ? 'skipped' : 'pending';
  return {
    id: 'scan',
    label: taskLabel('scan'),
    task: 'scan',
    status,
    attempts: 0,
    maxAttempts: 1,
    errorCode: null,
    errorMessage: null,
    nextRetryAt: null,
    description: taskDescription('scan'),
    retryable: false,
  };
}

export function buildPipelineGraph(
  file: Pick<FileDetail, 'jobs' | 'detectedMime' | 'scanStatus' | 'status'>,
): PipelineGraph {
  const jobs = file.jobs ?? [];
  const upload: PipelineNode = {
    id: 'upload',
    label: 'Upload',
    task: null,
    status: 'done',
    attempts: 1,
    maxAttempts: 1,
    description: 'The original file is stored and the upload is accepted.',
    retryable: false,
  };
  const scan = scanNode(jobs, file.scanStatus);
  const kind = file.detectedMime === 'application/pdf' ? 'pdf' : 'image';

  const taskNames =
    kind === 'image'
      ? ['inspect', 'thumbnail', 'compress']
      : ['pdf_info', 'pdf_text', 'pdf_preview'];

  const nodes: PipelineNode[] = [upload, scan];
  for (const task of taskNames) {
    const job = jobs.find((candidate) => candidate.task === task);
    nodes.push(job ? jobNode(job) : skippedNode(task));
  }

  const summaryBase = nodes.filter((node) => node.id !== 'done');
  const failed = summaryBase.filter((node) => node.status === 'failed').length;
  const active = summaryBase.filter((node) => node.status === 'processing' || node.status === 'retrying' || node.status === 'pending').length;
  const done = summaryBase.filter((node) => node.status === 'done' || node.status === 'skipped').length;
  const terminal = summaryBase.every((node) =>
    ['done', 'skipped', 'failed', 'canceled'].includes(node.status),
  );
  const doneStatus: PipelineNodeStatus = failed > 0 ? 'failed' : terminal ? 'done' : active > 0 ? 'processing' : 'pending';

  const doneNode: PipelineNode = {
    id: 'done',
    label: 'Done',
    task: null,
    status: doneStatus,
    attempts: 0,
    maxAttempts: 1,
    description:
      doneStatus === 'failed'
        ? 'Processing finished with a failure. Available artifacts remain downloadable.'
        : doneStatus === 'done'
          ? 'All requested processing tasks finished.'
          : 'Waiting for the remaining tasks.',
    retryable: false,
  };
  nodes.push(doneNode);

  const edges: PipelineEdge[] = [];
  if (kind === 'image') {
    edges.push({ from: 'upload', to: 'scan' });
    edges.push({ from: 'scan', to: 'inspect' });
    edges.push({ from: 'inspect', to: 'thumbnail' });
    edges.push({ from: 'inspect', to: 'compress' });
    edges.push({ from: 'thumbnail', to: 'done' });
    edges.push({ from: 'compress', to: 'done' });
  } else {
    edges.push({ from: 'upload', to: 'scan' });
    edges.push({ from: 'scan', to: 'pdf_info' });
    edges.push({ from: 'pdf_info', to: 'pdf_text' });
    edges.push({ from: 'pdf_info', to: 'pdf_preview' });
    edges.push({ from: 'pdf_text', to: 'done' });
    edges.push({ from: 'pdf_preview', to: 'done' });
  }

  const total = summaryBase.length;
  return {
    nodes,
    edges,
    summary: {
      total,
      done,
      failed,
      active,
      percent: total === 0 ? 0 : Math.round((done / total) * 100),
      hasFailure: failed > 0,
      retryable: summaryBase.some((node) => node.status === 'failed' && node.retryable),
    },
  };
}

export function jobStatusLabel(status: JobStatus): string {
  switch (status) {
    case 'pending':
      return 'Queued';
    case 'processing':
      return 'Processing';
    case 'done':
      return 'Done';
    case 'failed':
      return 'Failed';
    case 'cancelled':
      return 'Canceled';
  }
}
