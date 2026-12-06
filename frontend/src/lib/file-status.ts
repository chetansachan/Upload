import type { FileStatus } from './api/types';

export type StatusTone = 'ok' | 'run' | 'bad' | 'muted';

export interface StatusChip {
  tone: StatusTone;
  label: string;
  /** Short explanation used as the row's secondary line. */
  detail: string;
}

const STATUS_CHIP: Record<FileStatus, StatusChip> = {
  pending: { tone: 'run', label: 'Queued', detail: 'Waiting to start' },
  processing: { tone: 'run', label: 'Processing', detail: 'Preparing your file' },
  done: { tone: 'ok', label: 'Ready', detail: 'Ready to download' },
  failed: { tone: 'bad', label: 'Needs attention', detail: 'Processing failed' },
  rejected: { tone: 'bad', label: 'Rejected', detail: 'This file was not accepted' },
  deleted: { tone: 'muted', label: 'Deleted', detail: 'Removed from the library' },
};

export function statusChip(status: FileStatus): StatusChip {
  return STATUS_CHIP[status] ?? STATUS_CHIP.pending;
}

export function isFinished(status: FileStatus): boolean {
  return status === 'done';
}

export function needsAttention(status: FileStatus): boolean {
  return status === 'failed' || status === 'rejected';
}

export function isActive(status: FileStatus): boolean {
  return status === 'pending' || status === 'processing';
}
