import type { ArtifactRow, FileRow, JobRow } from '../../db/types';

export type JobStatus = 'pending' | 'processing' | 'done' | 'failed' | 'cancelled';
export type FileStatus = 'pending' | 'processing' | 'done' | 'failed' | 'rejected' | 'deleted';
export type ScanStatus = 'pending' | 'clean' | 'infected' | 'skipped' | 'error';

export const TERMINAL_JOB_STATUSES: ReadonlySet<JobStatus> = new Set(['done', 'failed', 'cancelled']);

export const ALLOWED_JOB_TRANSITIONS: Readonly<Record<JobStatus, readonly JobStatus[]>> = {
  pending: ['processing', 'cancelled'],
  processing: ['done', 'failed', 'pending', 'cancelled'],
  done: [],
  failed: ['pending'],
  cancelled: [],
};

export const ALLOWED_FILE_TRANSITIONS: Readonly<Record<FileStatus, readonly FileStatus[]>> = {
  pending: ['processing', 'done', 'failed', 'rejected', 'deleted'],
  processing: ['done', 'failed', 'rejected', 'deleted'],
  done: ['deleted'],
  failed: ['processing', 'deleted'],
  rejected: ['deleted'],
  deleted: [],
};

export function isTerminalJobStatus(status: JobStatus): boolean {
  return TERMINAL_JOB_STATUSES.has(status);
}

export function canTransitionJob(from: JobStatus, to: JobStatus): boolean {
  return ALLOWED_JOB_TRANSITIONS[from].includes(to);
}

export function canTransitionFile(from: FileStatus, to: FileStatus): boolean {
  return ALLOWED_FILE_TRANSITIONS[from].includes(to);
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled variant: ${JSON.stringify(value)}`);
}

export interface AggregateResult {
  status: FileStatus;
  partial: boolean;
  allTerminal: boolean;
  changed: boolean;
}

/**
 * Pure aggregation of task states into the file status exposed by the API.
 * - every task terminal and none failed -> `done`
 * - every task terminal and any failed  -> `failed` (`partial: true`)
 * - infected scan                       -> `rejected`
 * - otherwise                           -> `processing` (or `pending` before anything starts)
 */
export function aggregateJobStatuses(
  statuses: readonly JobStatus[],
  current: FileStatus,
  scanStatus: ScanStatus = 'skipped',
): AggregateResult {
  if (current === 'deleted' || current === 'rejected') {
    return { status: current, partial: current === 'rejected', allTerminal: false, changed: false };
  }

  const allTerminal = statuses.every((status) => TERMINAL_JOB_STATUSES.has(status));
  const anyFailed = statuses.some((status) => status === 'failed');
  const anyCancelled = statuses.some((status) => status === 'cancelled');

  if (allTerminal) {
    const status: FileStatus = scanStatus === 'infected' ? 'rejected' : anyFailed || anyCancelled ? 'failed' : 'done';
    return { status, partial: anyFailed || anyCancelled, allTerminal, changed: status !== current };
  }

  const started = statuses.some((status) => status === 'processing' || status === 'done' || status === 'failed');
  const status: FileStatus = started ? 'processing' : 'pending';
  return { status, partial: anyFailed, allTerminal, changed: status !== current };
}

export function buildPayloadData(input: {
  file: FileRow;
  status: FileStatus;
  partial: boolean;
  artifacts: ArtifactRow[];
  jobs: JobRow[];
}): Record<string, unknown> {
  return {
    fileId: input.file.id,
    status: input.status,
    partial: input.partial,
    originalName: input.file.original_name,
    detectedMime: input.file.detected_mime,
    sizeBytes: input.file.size_bytes,
    checksumSha256: input.file.checksum_sha256,
    artifacts: input.artifacts.map((artifact) => ({
      kind: artifact.kind,
      variant: artifact.variant,
      mime: artifact.mime,
      sizeBytes: artifact.size_bytes,
      ...(artifact.width !== null ? { width: artifact.width } : {}),
      ...(artifact.height !== null ? { height: artifact.height } : {}),
    })),
    jobs: input.jobs.map((job) => ({
      task: job.task,
      status: job.status,
      attempts: job.attempts,
      errorCode: job.error_code,
    })),
  };
}
