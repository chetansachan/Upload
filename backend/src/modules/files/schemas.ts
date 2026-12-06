import { Type } from '@sinclair/typebox';
import type { FileRow, JobStatus } from '../../db/types';
import { getTaskDefinition } from '../../processing/registry';

export const FILE_STATUSES = [
  'pending',
  'processing',
  'done',
  'failed',
  'rejected',
  'deleted',
] as const;

export const FileStatusSchema = Type.Union([
  Type.Literal('pending'),
  Type.Literal('processing'),
  Type.Literal('done'),
  Type.Literal('failed'),
  Type.Literal('rejected'),
  Type.Literal('deleted'),
]);

export const JobStatusSchema = Type.Union([
  Type.Literal('pending'),
  Type.Literal('processing'),
  Type.Literal('done'),
  Type.Literal('failed'),
  Type.Literal('cancelled'),
]);

export const JobSchema = Type.Object({
  id: Type.String(),
  task: Type.String(),
  status: JobStatusSchema,
  attempts: Type.Integer(),
  maxAttempts: Type.Integer(),
  errorCode: Type.Union([Type.String(), Type.Null()]),
  errorMessage: Type.Union([Type.String(), Type.Null()]),
  createdAt: Type.String(),
  startedAt: Type.Union([Type.String(), Type.Null()]),
  finishedAt: Type.Union([Type.String(), Type.Null()]),
  nextRetryAt: Type.Union([Type.String(), Type.Null()]),
});

export const ArtifactSchema = Type.Object({
  kind: Type.String(),
  variant: Type.String(),
  mime: Type.String(),
  sizeBytes: Type.Integer(),
  width: Type.Union([Type.Integer(), Type.Null()]),
  height: Type.Union([Type.Integer(), Type.Null()]),
  checksum: Type.Union([Type.String(), Type.Null()]),
});

export const FileSchema = Type.Object({
  id: Type.String(),
  status: FileStatusSchema,
  partial: Type.Boolean(),
  originalName: Type.String(),
  declaredMime: Type.Union([Type.String(), Type.Null()]),
  detectedMime: Type.String(),
  sizeBytes: Type.Integer(),
  checksumSha256: Type.String(),
  scanStatus: Type.String(),
  metadata: Type.Record(Type.String(), Type.Unknown()),
  createdAt: Type.String(),
  processedAt: Type.Union([Type.String(), Type.Null()]),
});

export const FileDetailSchema = Type.Object({
  id: Type.String(),
  status: FileStatusSchema,
  partial: Type.Boolean(),
  originalName: Type.String(),
  declaredMime: Type.Union([Type.String(), Type.Null()]),
  detectedMime: Type.String(),
  sizeBytes: Type.Integer(),
  checksumSha256: Type.String(),
  scanStatus: Type.String(),
  metadata: Type.Record(Type.String(), Type.Unknown()),
  createdAt: Type.String(),
  processedAt: Type.Union([Type.String(), Type.Null()]),
  jobs: Type.Array(JobSchema),
  artifacts: Type.Array(ArtifactSchema),
});

export const FileListSchema = Type.Object({
  items: Type.Array(FileSchema),
  nextCursor: Type.Union([Type.String(), Type.Null()]),
});

export const UploadQuerySchema = Type.Object(
  {
    callbackUrl: Type.Optional(Type.String({ maxLength: 2048 })),
    tasks: Type.Optional(Type.String({ maxLength: 500 })),
  },
  { additionalProperties: false },
);

export const UploadResponseSchema = Type.Object({
  id: Type.String(),
  status: FileStatusSchema,
  webhookSecret: Type.Optional(Type.String()),
});

export const FileParamsSchema = Type.Object({ id: Type.String({ format: 'uuid' }) });

export const ListQuerySchema = Type.Object(
  {
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100, default: 20 })),
    cursor: Type.Optional(Type.String({ format: 'uuid' })),
    // A single status, or a comma-separated set ("pending,processing") so the
    // console can poll everything still in flight in one request.
    status: Type.Optional(Type.String({ pattern: '^[a-z]+(,[a-z]+)*$' })),
  },
  { additionalProperties: false },
);

export const ReprocessResponseSchema = Type.Object({
  id: Type.String(),
  status: FileStatusSchema,
  enqueued: Type.Integer(),
});

export function fileResponse(file: FileRow) {
  return {
    id: file.id,
    status: file.status,
    partial: file.status === 'failed',
    originalName: file.original_name,
    declaredMime: file.declared_mime,
    detectedMime: file.detected_mime,
    sizeBytes: file.size_bytes,
    checksumSha256: file.checksum_sha256,
    scanStatus: file.scan_status,
    metadata: file.metadata,
    createdAt: file.created_at.toISOString(),
    processedAt: file.processed_at ? file.processed_at.toISOString() : null,
  };
}

export function jobResponse(job: {
  id: string;
  task: string;
  status: JobStatus;
  attempts: number;
  error_code: string | null;
  error_message: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
  next_retry_at?: Date | null;
}) {
  return {
    id: job.id,
    task: job.task,
    status: job.status,
    attempts: job.attempts,
    maxAttempts: getTaskDefinition(job.task)?.retry.attempts ?? 1,
    errorCode: job.error_code,
    errorMessage: job.error_message,
    createdAt: job.created_at.toISOString(),
    startedAt: job.started_at ? job.started_at.toISOString() : null,
    finishedAt: job.finished_at ? job.finished_at.toISOString() : null,
    nextRetryAt: job.next_retry_at ? job.next_retry_at.toISOString() : null,
  };
}

export function artifactResponse(artifact: {
  kind: string;
  variant: string;
  mime: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  checksum: string | null;
}) {
  return {
    kind: artifact.kind,
    variant: artifact.variant,
    mime: artifact.mime,
    sizeBytes: artifact.size_bytes,
    width: artifact.width,
    height: artifact.height,
    checksum: artifact.checksum,
  };
}
