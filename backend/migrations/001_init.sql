-- Up Migration

CREATE TABLE users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user',
  quota_bytes bigint NOT NULL CHECK (quota_bytes >= 0),
  storage_used_bytes bigint NOT NULL DEFAULT 0 CHECK (storage_used_bytes >= 0),
  storage_reserved_bytes bigint NOT NULL DEFAULT 0 CHECK (storage_reserved_bytes >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_role_check CHECK (role IN ('user', 'admin'))
);

CREATE TABLE files (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  original_name text NOT NULL,
  declared_mime text,
  detected_mime text NOT NULL,
  ext text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 text NOT NULL,
  storage_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  scan_status text NOT NULL DEFAULT 'pending',
  callback_url text,
  callback_secret_enc text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  deleted_at timestamptz,
  version integer NOT NULL DEFAULT 0,
  CONSTRAINT files_status_check CHECK (status IN ('pending', 'processing', 'done', 'failed', 'rejected', 'deleted')),
  CONSTRAINT files_scan_status_check CHECK (scan_status IN ('pending', 'clean', 'infected', 'skipped', 'error'))
);

CREATE TABLE processing_jobs (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES files (id) ON DELETE CASCADE,
  task text NOT NULL,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  params_hash text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  queue_job_id text,
  error_code text,
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  next_retry_at timestamptz,
  last_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT processing_jobs_status_check CHECK (status IN ('pending', 'processing', 'done', 'failed', 'cancelled')),
  CONSTRAINT processing_jobs_unique UNIQUE (file_id, task, params_hash)
);

CREATE TABLE artifacts (
  id uuid PRIMARY KEY,
  file_id uuid NOT NULL REFERENCES files (id) ON DELETE CASCADE,
  job_id uuid REFERENCES processing_jobs (id) ON DELETE SET NULL,
  kind text NOT NULL,
  variant text NOT NULL,
  storage_key text NOT NULL,
  mime text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  width integer,
  height integer,
  checksum text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT artifacts_unique UNIQUE (file_id, kind, variant)
);

CREATE TABLE quota_reservations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  status text NOT NULL DEFAULT 'pending',
  expires_at timestamptz NOT NULL,
  file_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quota_reservations_status_check CHECK (status IN ('pending', 'committed', 'released'))
);

CREATE TABLE webhook_endpoints (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  url text NOT NULL,
  secret_enc text NOT NULL,
  events text[] NOT NULL DEFAULT ARRAY['file.processed', 'file.failed']::text[],
  is_active boolean NOT NULL DEFAULT true,
  consecutive_failures integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webhook_events (
  id uuid PRIMARY KEY,
  type text NOT NULL,
  file_id uuid REFERENCES files (id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz
);

CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY,
  event_id uuid NOT NULL REFERENCES webhook_events (id) ON DELETE CASCADE,
  endpoint_id uuid REFERENCES webhook_endpoints (id) ON DELETE SET NULL,
  callback_url text,
  attempt integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending',
  status_code integer,
  duration_ms integer,
  error text,
  response_body text,
  next_attempt_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT webhook_deliveries_status_check CHECK (status IN ('pending', 'success', 'failed'))
);

CREATE TABLE dead_letters (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES processing_jobs (id) ON DELETE CASCADE,
  file_id uuid NOT NULL,
  task text NOT NULL,
  error_code text,
  error_message text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE idempotency_keys (
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key text NOT NULL,
  request_hash text NOT NULL,
  file_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- Indexes
CREATE INDEX files_owner_id_idx ON files (owner_id, id DESC);
CREATE INDEX files_non_terminal_idx ON files (status) WHERE status IN ('pending', 'processing');
CREATE INDEX files_deleted_idx ON files (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX processing_jobs_status_idx ON processing_jobs (status, next_retry_at);
CREATE INDEX processing_jobs_file_idx ON processing_jobs (file_id);
CREATE INDEX artifacts_file_id_idx ON artifacts (file_id);
CREATE INDEX webhook_deliveries_pending_idx ON webhook_deliveries (next_attempt_at) WHERE status = 'pending';
CREATE INDEX webhook_events_owner_idx ON webhook_events (owner_id, created_at DESC);
CREATE INDEX quota_reservations_pending_idx ON quota_reservations (expires_at) WHERE status = 'pending';
CREATE UNIQUE INDEX webhook_deliveries_event_target_idx
  ON webhook_deliveries (event_id, COALESCE(endpoint_id::text, callback_url));

-- Down Migration

DROP TABLE IF EXISTS idempotency_keys;
DROP TABLE IF EXISTS dead_letters;
DROP TABLE IF EXISTS webhook_deliveries;
DROP TABLE IF EXISTS webhook_events;
DROP TABLE IF EXISTS webhook_endpoints;
DROP TABLE IF EXISTS quota_reservations;
DROP TABLE IF EXISTS artifacts;
DROP TABLE IF EXISTS processing_jobs;
DROP TABLE IF EXISTS files;
DROP TABLE IF EXISTS users;
