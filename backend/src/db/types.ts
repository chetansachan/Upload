import type { ColumnType, Generated, Selectable } from 'kysely';

export type Role = 'user' | 'admin';
export type FileStatus = 'pending' | 'processing' | 'done' | 'failed' | 'rejected' | 'deleted';
export type ScanStatus = 'pending' | 'clean' | 'infected' | 'skipped' | 'error';
export type JobStatus = 'pending' | 'processing' | 'done' | 'failed' | 'cancelled';
export type ReservationStatus = 'pending' | 'committed' | 'released';
export type DeliveryStatus = 'pending' | 'success' | 'failed';
export type JsonObject = Record<string, unknown>;

type Nullable<T> = ColumnType<T | null, T | null | undefined, T | null>;

export interface UsersTable {
  id: string;
  email: string;
  password_hash: string;
  role: Generated<Role>;
  quota_bytes: number;
  storage_used_bytes: Generated<number>;
  storage_reserved_bytes: Generated<number>;
  created_at: Generated<Date>;
}

export interface FilesTable {
  id: string;
  owner_id: string;
  original_name: string;
  declared_mime: Nullable<string>;
  detected_mime: string;
  ext: string;
  size_bytes: number;
  checksum_sha256: string;
  storage_key: string;
  status: Generated<FileStatus>;
  scan_status: Generated<ScanStatus>;
  callback_url: Nullable<string>;
  callback_secret_enc: Nullable<string>;
  metadata: Generated<JsonObject>;
  created_at: Generated<Date>;
  processed_at: Nullable<Date>;
  deleted_at: Nullable<Date>;
  version: Generated<number>;
}

export interface ProcessingJobsTable {
  id: string;
  file_id: string;
  task: string;
  params: Generated<JsonObject>;
  params_hash: string;
  status: Generated<JobStatus>;
  attempts: Generated<number>;
  queue_job_id: Nullable<string>;
  error_code: Nullable<string>;
  error_message: Nullable<string>;
  started_at: Nullable<Date>;
  finished_at: Nullable<Date>;
  next_retry_at: Nullable<Date>;
  last_attempt_at: Nullable<Date>;
  created_at: Generated<Date>;
}

export interface ArtifactsTable {
  id: string;
  file_id: string;
  job_id: Nullable<string>;
  kind: string;
  variant: string;
  storage_key: string;
  mime: string;
  size_bytes: number;
  width: Nullable<number>;
  height: Nullable<number>;
  checksum: Nullable<string>;
  created_at: Generated<Date>;
}

export interface QuotaReservationsTable {
  id: string;
  user_id: string;
  bytes: number;
  status: Generated<ReservationStatus>;
  expires_at: Date;
  file_id: Nullable<string>;
  created_at: Generated<Date>;
}

export interface WebhookEndpointsTable {
  id: string;
  owner_id: string;
  url: string;
  secret_enc: string;
  events: Generated<string[]>;
  is_active: Generated<boolean>;
  consecutive_failures: Generated<number>;
  created_at: Generated<Date>;
}

export interface WebhookEventsTable {
  id: string;
  type: string;
  file_id: Nullable<string>;
  owner_id: string;
  payload: JsonObject;
  created_at: Generated<Date>;
  dispatched_at: Nullable<Date>;
}

export interface WebhookDeliveriesTable {
  id: string;
  event_id: string;
  endpoint_id: Nullable<string>;
  callback_url: Nullable<string>;
  attempt: Generated<number>;
  status: Generated<DeliveryStatus>;
  status_code: Nullable<number>;
  duration_ms: Nullable<number>;
  error: Nullable<string>;
  response_body: Nullable<string>;
  next_attempt_at: Nullable<Date>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DeadLettersTable {
  id: string;
  job_id: string;
  file_id: string;
  task: string;
  error_code: Nullable<string>;
  error_message: Nullable<string>;
  payload: Generated<JsonObject>;
  created_at: Generated<Date>;
}

export interface IdempotencyKeysTable {
  user_id: string;
  key: string;
  request_hash: string;
  file_id: Nullable<string>;
  created_at: Generated<Date>;
}

export interface DB {
  users: UsersTable;
  files: FilesTable;
  processing_jobs: ProcessingJobsTable;
  artifacts: ArtifactsTable;
  quota_reservations: QuotaReservationsTable;
  webhook_endpoints: WebhookEndpointsTable;
  webhook_events: WebhookEventsTable;
  webhook_deliveries: WebhookDeliveriesTable;
  dead_letters: DeadLettersTable;
  idempotency_keys: IdempotencyKeysTable;
}

export type UserRow = Selectable<UsersTable>;
export type FileRow = Selectable<FilesTable>;
export type JobRow = Selectable<ProcessingJobsTable>;
export type ArtifactRow = Selectable<ArtifactsTable>;
export type ReservationRow = Selectable<QuotaReservationsTable>;
export type EndpointRow = Selectable<WebhookEndpointsTable>;
export type EventRow = Selectable<WebhookEventsTable>;
export type DeliveryRow = Selectable<WebhookDeliveriesTable>;
export type DeadLetterRow = Selectable<DeadLettersTable>;
