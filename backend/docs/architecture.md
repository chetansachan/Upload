# Architecture

## Components

| Component | Process | Responsibility |
|---|---|---|
| API | `dist/server.js` | auth, rate limiting, streaming upload, status, signed URL issuance, webhook CRUD |
| Worker | `dist/worker.js` | scan, image/PDF processing, webhook dispatch, maintenance sweeper |
| PostgreSQL | external | source of truth: files, jobs, artifacts, quotas, webhook outbox/deliveries, dead letters |
| Redis + BullMQ | external | transport only: queues, retries, backoff, scheduling |
| S3/MinIO | external | originals (`uploads/<owner>/<file>/original`) and artifacts (`artifacts/<file>/<kind>_<variant>.<ext>`) |
| ClamAV | optional | virus scanning via clamd `INSTREAM` |

## Upload path

1. `onRequest` request context → rate limit → JWT verification (`@fastify/jwt`) → role check.
2. Handler reads the first multipart part with limits; options come from the query string.
3. Content-Length fast fail, then **atomic quota reservation** using a conditional `UPDATE` on `users`.
4. Pipeline: `part.file` → `IdleTimeout` → `ByteLimit` → `Sniff` (magic bytes + declared-MIME comparison) → `Sha256` → `StorageDriver.createUpload` (S3 multipart via `lib-storage` or local temp file + rename).
5. One transaction: insert `files` (`pending`), insert `processing_jobs` (`pending`), commit the reservation into `storage_used_bytes`, record the idempotency key.
6. After commit: enqueue every job (`jobId = processing_jobs.id`) and return `202` with `Location`.
7. Any failure before commit aborts the multipart upload, deletes the partial object, releases the reservation and idempotency key.

The API never holds a whole file: the sniff buffers only ~4 KiB, the hash transform passes bytes through, and the S3 sink bounds memory to `queueSize × partSize`.

## Processing path

1. Worker receives a task, compares-and-sets `PENDING → PROCESSING`. A duplicate delivery sees a non-`pending` row and acknowledges without work.
2. Non-scan tasks check `files.scan_status` (wait while `pending`, fail permanently if `infected`/`error`).
3. The handler streams the original from storage, writes deterministic artifact keys, and returns artifact metadata.
4. Transaction: upsert artifacts (`UNIQUE(file_id, kind, variant)`), merge file metadata, mark the task `DONE`, then aggregate the file under `SELECT … FOR UPDATE`.
5. When every task is terminal: set `files.status` (`done` / `failed` / `rejected`), stamp `processed_at`, insert a `webhook_events` outbox row, enqueue after commit.
6. Errors are classified: permanent → `UnrecoverableError` + dead letter; transient → `PENDING` + exponential BullMQ retry; exhausted → dead letter + `FAILED`.

## Why Postgres owns state

BullMQ job ids equal Postgres task ids and payloads contain ids only. Losing Redis loses transport, not state. The maintenance sweeper:

- re-enqueues `PENDING` tasks older than `SWEEP_PENDING_GRACE_MS` (covers enqueue failures and Redis flushes),
- returns stuck `PROCESSING` tasks to `PENDING` after `JOB_STALE_MS`,
- releases expired quota reservations,
- re-enqueues pending webhook deliveries,
- purges soft-deleted files after retention and deletes orphan objects,
- reports quota drift against `SUM(size_bytes)`.

## Queue isolation

`image`, `pdf`, `scan`, `webhook`, `maintenance` are separate queues with independent concurrency. A slow PDF cannot starve image jobs, scan is isolated, and webhook retries do not consume processing capacity.

## Completion detection

Completion is DB-driven rather than relying on BullMQ flow semantics: each terminal task calls `sweepFileStatus`, which locks the file row, recomputes the aggregate, and inserts exactly one outbox event (terminal files with `processed_at` are ignored, so duplicates are no-ops).

## Downloads

- `s3` driver: presigned GET signed with a **public-endpoint** client, with `ResponseContentDisposition`/`ResponseContentType`.
- `local` driver: HMAC-signed `/v1/d/:token` URL, constant-time verification, `kid` rotation, `exp`, optional disposition.
- The token route supports single `Range` requests, `ETag`, `Accept-Ranges`, `Content-Length`, `nosniff`, `CSP: sandbox`, and destroys the storage stream when the client disconnects.

## Scaling

- API is stateless; scale behind a proxy with request buffering **off**.
- Worker replicas scale on queue depth/wait time; split deployments per queue if PDF load differs.
- Cap `API concurrency × 32 MiB` for the S3 sink plus libvips usage (`CONCURRENCY_IMAGE × sharp threads`).
- Stop grace period must exceed the longest task, otherwise locks expire and jobs are retried.
