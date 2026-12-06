# File Service — streaming uploads, async processing, signed delivery

> This is the backend package. Run all commands from the `backend/` directory (see the root README for the monorepo).

A production-shaped file service built with **Fastify 5**, **PostgreSQL**, **Redis/BullMQ**, **S3/MinIO**, **sharp** and **poppler**. Clients upload images and PDFs; the API streams them to object storage without buffering a whole file; workers produce thumbnails, compressed variants, PDF text/page counts, and previews in the background; results are served through expiring signed URLs and signed webhooks.

```
Client ──HTTPS──► API (stateless, N instances)
                    1. authenticate + rate limit
                    2. reserve quota (atomic in Postgres)
                    3. stream multipart ─► byte limit ─► magic-byte sniff ─► sha256 ─► object storage
                    4. TX: files + processing_jobs (PENDING) + commit quota
                    5. enqueue after commit ─► 202 Accepted
                         │                                   │
                         ▼                                   ▼
                   PostgreSQL                         Redis + BullMQ
        files · jobs · artifacts · quotas ·            image · pdf · scan
        webhook outbox + deliveries                    webhook · maintenance
                         ▲                                   │
                         └──── state updates ◄───────────────┘
                                     Worker processes (separate entrypoint)
                                       scan → inspect/thumbnails/compress
                                            → pdf info/text/preview → finalize
                                                       │
                                                       ▼
                                               Object storage (S3/MinIO/local)
                                                       │
                          finalize ─► webhook outbox ─► signed, SSRF-guarded delivery
```

## Quick start

### Docker Compose (Postgres, Redis, MinIO, API, worker, migrations)

```bash
cp .env.example .env            # optional; compose has sane dev defaults
docker compose up --build
```

- API: <http://localhost:3000>
- Swagger UI: <http://localhost:3000/docs>
- MinIO console: <http://localhost:9001> (`minioadmin` / `minioadmin`)
- Health: `/health/live`, `/health/ready`; metrics: `/metrics`

Seed a user and upload a file:

```bash
curl -s -X POST localhost:3000/v1/auth/register \
  -H 'content-type: application/json' \
  -d '{"email":"me@example.com","password":"password123"}'
# copy accessToken
curl -s -X POST 'localhost:3000/v1/files?tasks=thumbnail,compress' \
  -H "authorization: Bearer $TOKEN" \
  -F 'file=@fixtures/good.png;type=image/png'
```

`scripts/make-fixtures.ts` generates good and hostile fixtures (fake JPEG with MZ bytes, SVG, corrupt PDF, EICAR).

### Local development

```bash
npm install
docker compose up -d postgres redis minio minio-init
npm run migrate
npm run dev            # API on :3000
npm run dev:worker     # worker in another terminal
```

Requires Node 22+. The tests use Testcontainers and therefore Docker.

## What it demonstrates

| Principle | Implementation |
|---|---|
| Never trust the client | magic-byte allowlist (`file-type`), declared/detected MIME comparison, size enforced while streaming, server-generated UUID storage keys, sanitized filenames, SSRF-validated webhook URLs |
| Stream everything | `req.file()` → `ByteLimit` → `Sniff` → `Sha256` → storage multipart sink; no `toBuffer()` / `attachFieldsToBody` |
| Thin API, heavy workers | separate `worker.ts` entrypoint/container, isolated queues with independent concurrency |
| Postgres is truth | task state, artifacts, quotas, webhook outbox; BullMQ job id = Postgres task id; sweeper rebuilds Redis |
| Idempotent tasks | compare-and-set state transitions, deterministic artifact keys, artifact upserts, duplicate-delivery no-ops |
| Storage abstraction | `StorageDriver` with `local` and `s3` implementations; branded `StorageKey` minted only in `storage/keys.ts` |

## API

| Endpoint | Purpose |
|---|---|
| `POST /v1/auth/register`, `/login`, `/refresh` | JWT access/refresh tokens |
| `POST /v1/files?callbackUrl=&tasks=thumbnail,compress` | multipart upload → `202` + `Location` |
| `GET /v1/files?limit=&cursor=&status=` | cursor pagination |
| `GET /v1/files/:id` | status + `jobs[]` + `artifacts[]` (no storage keys leak) |
| `GET /v1/files/:id/jobs` | task-level detail |
| `POST /v1/files/:id/reprocess` | re-run failed tasks |
| `DELETE /v1/files/:id` | soft delete, frees quota immediately, purged after retention |
| `GET /v1/files/:id/download-url?variant=original\|thumbnail:w320\|compressed&expiresIn=300` | presigned S3 URL (S3 driver) or API-signed token |
| `GET /v1/d/:token` | token download with `Range`, ETag, `nosniff`, attachment/inline |
| `POST/GET/DELETE /v1/webhooks`, `POST /v1/webhooks/:id/test`, `GET .../deliveries`, `POST .../redeliver` | webhook management |
| `GET /v1/me/usage` | quota usage |
| `GET /v1/admin/dead-letters`, `POST /v1/admin/jobs/:id/retry`, `GET /v1/admin/stats`, `GET /v1/admin/queues` | admin only |
| `GET /health/live`, `/health/ready`, `/metrics`, `/docs` | ops |

Upload options must be **query parameters** (`callbackUrl`, `tasks`). This avoids the multipart trap where fields placed after the file part are not visible to the handler.

When `callbackUrl` is supplied, the `202` response also returns a per-upload `webhookSecret` (shown once) used to verify `X-Signature` on deliveries for that upload. Registered endpoints get their secret from `POST /v1/webhooks`.

### Status response

```json
{
  "id": "…",
  "status": "processing",
  "partial": false,
  "jobs": [{ "task": "thumbnail", "status": "done" }],
  "artifacts": [{ "kind": "thumbnail", "variant": "w320", "mime": "image/webp", "sizeBytes": 18234 }]
}
```

## State machine

```
job:    PENDING ──► PROCESSING ──► DONE
           ▲            │  └──────► FAILED ──► PENDING (reprocess)
           └────────────┘ retry scheduled
                        └─────────► CANCELLED

file:   pending ──► processing ──► done
                         │  └────► failed   (partial: true)
                         └───────► rejected (infected scan)
   any non-deleted ───────────────► deleted
```

Transitions are compare-and-set `UPDATE … WHERE status = $expected`. The file status is aggregated from task states after every terminal task, under a row lock on `files`.

## Security controls

| Threat | Control |
|---|---|
| Disguised/malicious uploads | 4 KB magic-byte sniff, strict allowlist (JPEG/PNG/WebP/GIF/AVIF/PDF), declared/detected mismatch rejection, SVG/HTML rejected |
| Oversized/slow uploads | multipart `fileSize`, independent `ByteLimit`, idle timeout, Content-Length fast fail, rate limits, quota |
| Image/PDF bombs | `limitInputPixels`, page/text/time caps, poppler subprocess timeouts, temp dirs always cleaned |
| Path traversal | server-side UUID keys, branded `StorageKey`, local driver root containment check |
| Header injection / XSS | filename sanitization + RFC 6266 encoding, `nosniff`, attachment by default, CSP `sandbox` on downloads |
| BOLA | ownership check on every file route; 404 for other users' files |
| Signed URL forgery/replay | HMAC-SHA256 with `kid` rotation, constant-time compare, short max TTL |
| SSRF via webhooks | https by default, no credentials, private/loopback/link-local/metadata ranges blocked at validation **and** at connect time (custom undici `lookup` defeats DNS rebinding), redirects not followed |
| Webhook spoofing | Stripe-style `t=…,v1=…` HMAC with timestamp tolerance, `X-Event-Id` for receiver idempotency |
| Secret leakage | env-only config, pino redaction, webhook secrets AES-256-GCM encrypted at rest |
| Queue abuse | IDs-only payloads, bounded attempts, per-user quotas and rate limits |

## Failure handling

| Scenario | Behaviour |
|---|---|
| API dies mid-upload | multipart upload aborted, partial object deleted, reservation released, idempotency key freed |
| Redis down at enqueue | upload still `202`; tasks remain `pending`; sweeper re-enqueues after grace period |
| Redis flushed | sweeper rebuilds the queue from Postgres (tested) |
| Worker crash mid-job | stalled detection re-queues; compare-and-set makes duplicates harmless |
| Poison file | permanent error → task `failed`, dead letter, file `failed` with partial artifacts, `file.failed` webhook |
| Transient storage/DB error | retried with exponential backoff; exhausted retries dead-lettered |
| Webhook receiver down | exponential backoff; delivery rows record every attempt; disabled after repeated failures or `410` |
| Duplicate job delivery | `PENDING → PROCESSING` CAS fails, job acknowledged without side effects |
| Quota drift | sweeper reports drift against `SUM(files.size_bytes)` |

## Configuration

Copy `.env.example`. Highlights: `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `URL_SIGNING_KEYS` (`kid:secret` list, first active), `STORAGE_DRIVER=local|s3`, `S3_*`, `MAX_FILE_BYTES`, `DEFAULT_QUOTA_BYTES`, `MAX_URL_TTL_SECONDS`, `SCANNER=noop|clamav`, per-queue concurrency, `WEBHOOK_ALLOW_PRIVATE`/`WEBHOOK_ALLOW_HTTP` (dev only), `SWEEP_*`, `JOB_STALE_MS`, `RETENTION_DAYS`.

Redis **must** run with `maxmemory-policy noeviction` and persistence enabled; evicting queue keys corrupts BullMQ state.

## Testing

```bash
npm run test:unit         # 135 fast unit tests, no Docker
npm run test:integration  # Testcontainers: Postgres + Redis, real workers
npm run test:security     # hostile uploads, BOLA, tokens, SSRF
npm run test:failure      # Redis flush recovery, stuck jobs, webhook retry, dead letters
npm run test:e2e          # full lifecycle, signed webhook, OpenAPI, health, metrics
npm run test:load         # guarded: RUN_LOAD_TESTS=1 (concurrent uploads)
npm run test:optional     # guarded: RUN_CLAMAV_TESTS=1 (ClamAV/EICAR, slow)
npm run test:all
```

- Unit: sniff across 1-byte chunk boundaries, byte limit, idle timeout, HMAC token tamper/expiry/rotation, state machine + property tests, quota math + property tests, SSRF IP table, filename sanitization, storage key traversal, retry classification, range parsing, PDF info parsing, task registry validation, local storage contract.
- Integration: upload → jobs → artifacts → signed downloads, Range requests, cursor pagination, idempotency replay/conflict, soft delete, quota under 10 concurrent uploads.
- Security: exe renamed `.jpg`, SVG, MIME mismatch, oversized (with and without Content-Length) with orphan/reservation cleanup, traversal and CRLF filenames, BOLA, refresh token misuse, tampered/expired tokens, invalid variants, SSRF URL rejection, download hardening.
- Failure: Redis flush rebuild, stale `PROCESSING` recovery, webhook retry with backoff and signature verification, permanent task failure → dead letter + `file.failed` webhook, admin authorization.
- End-to-end: webhook signature over the exact received body, OpenAPI contract does not expose storage keys, readiness checks DB/Redis/storage, PDF pipeline (skipped when poppler is not installed).
- Optional: ClamAV `INSTREAM` scanning against the EICAR test string (slow image download, opt-in).

### Streaming proof

The upload path never buffers: `test/unit/streams.test.ts` asserts bytes reach the sink before the source finishes. For a real RSS chart:

```bash
docker compose up -d
BASE_URL=http://localhost:3000 CONCURRENCY=10 SIZE_MB=25 DURATION=30 npm run load
docker stats --no-stream file-service-api-1
```

RSS should stay flat while throughput scales with concurrency. The S3 multipart sink holds at most `queueSize × partSize` (4 × 8 MiB) per in-flight upload; budget memory as `max concurrent uploads × 32 MiB`.

## Layout

```
src/
  app.ts server.ts worker.ts migrate-cli.ts
  config/            env schema, MIME allowlist, limits
  plugins/           auth, errors (RFC 9457), security, swagger, infra, metrics, request context
  modules/
    auth users files downloads jobs quota webhooks admin health
  processing/        registry + image/pdf/scan handlers
  queues/            connection, queue bundle, producers, processors
  storage/           driver interface, keys (branded), local + s3 drivers
  streams/           sniff, byte limit, sha256, idle timeout
  db/                Kysely types, client, migrator
test/                unit · integration · security · failure · e2e · load
migrations/          ordered SQL
docs/                architecture, state machine, security, runbook, ADRs
```

## Known limitations / deliberate deviations

- **No `bull-board`**: admin queue depth is exposed as JSON (`/v1/admin/queues`). Add `@bull-board/fastify` if a UI is wanted.
- **Per-upload webhook secret** added to `files` (encrypted) so `callbackUrl` deliveries can be verified; the spec's table had no place for it.
- **Soft delete frees quota immediately**; storage objects are purged by the sweeper after `RETENTION_DAYS`.
- **Rate limiting is in-process** (per API instance), not Redis-backed.
- **No OpenTelemetry tracing** yet; logs include `requestId`, `fileId`, `task`, attempts.
- **Migrations use a small ordered SQL runner**, with node-pg-migrate-compatible `-- Up Migration` markers (node-pg-migrate itself is not a dependency).
- **npm** is used for the lockfile; pnpm works too.
- Direct-to-S3 presigned uploads, tus resumable uploads, dedupe, OCR and on-the-fly transforms are stretch goals not implemented.
- Redis must be configured with `noeviction`; this is documented, not enforced at runtime.

See `docs/` for the deeper write-ups and interview talking points.
