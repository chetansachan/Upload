# Runbook

## Health

- `GET /health/live` — process is up (no dependencies).
- `GET /health/ready` — checks Postgres (`SELECT`), Redis (`PING`), storage (bucket/head or local write probe). Returns `503` with per-check booleans when degraded.
- `GET /metrics` — Prometheus text format: uploads, bytes, duration, job runs/duration, webhook outcomes, quota rejections.

## Common incidents

### Uploads return 503 / queues are not moving

1. `GET /health/ready` — identify the failing dependency.
2. Check Redis memory policy: `redis-cli CONFIG GET maxmemory-policy` must be `noeviction`.
3. Check worker logs for `Worker error` / repeated `Job failed`.
4. If Redis was flushed or restarted, wait for the maintenance sweep (or enqueue `maintenance`/`sweep`) — the DB is the source of truth and pending tasks are re-enqueued.

### Tasks stuck in `processing`

The job may be running longer than `JOB_STALE_MS` (default 120 s). The sweeper resets stale rows to `pending` and re-enqueues. If a specific file repeatedly stalls, inspect worker logs for timeouts and check poppler/sharp resource limits.

### Dead letters

```bash
curl -H "authorization: Bearer $ADMIN_TOKEN" "$API/v1/admin/dead-letters"
curl -X POST -H "authorization: Bearer $ADMIN_TOKEN" "$API/v1/admin/jobs/$JOB_ID/retry"
```

Dead letters also appear as `processing_jobs.status='failed'` and `files.status='failed'` with `partial: true`.

### Webhooks failing

`GET /v1/webhooks/:id/deliveries` shows attempts, status codes, latency and truncated responses. Endpoints auto-disable after 10 final failures or on `410`. Redeliver with `POST /v1/webhooks/:id/deliveries/:deliveryId/redeliver` after fixing the receiver.

If webhooks were registered before an SSRF policy change, re-register them; validation also runs at delivery time.

### Quota drift

The sweeper logs `Quota drift detected` with `drift`, `used`, `actual` per user. Compare:

```sql
SELECT u.id, u.storage_used_bytes, COALESCE(SUM(f.size_bytes), 0) AS actual
FROM users u LEFT JOIN files f ON f.owner_id = u.id AND f.status <> 'deleted'
GROUP BY u.id HAVING u.storage_used_bytes <> COALESCE(SUM(f.size_bytes), 0);
```

Correct `users.storage_used_bytes` from the aggregate during a maintenance window.

### Graceful shutdown

- API: `app.close()` stops accepting connections, finishes in-flight requests, closes queues/Redis/Postgres.
- Worker: `worker.close()` waits for active jobs. `docker stop` grace periods are 30 s (API) and 120 s (worker); keep the worker grace above the longest task, otherwise locks expire and jobs are retried (safe because handlers are idempotent).

## Backup / restore

- Postgres is authoritative: back up `files`, `processing_jobs`, `artifacts`, `quota_*`, `webhook_*`.
- Object storage holds bytes; DB keys point at objects. Restoring DB without objects yields `OBJECT_NOT_FOUND` on download; the sweeper deletes DB rows only after retention.
- Redis is disposable: restoring an empty Redis is safe; the sweeper rebuilds queues.

## Disk / temp

Worker temp files live under `os.tmpdir()` per job and are removed in `finally`. Mount `/tmp` as tmpfs with a size limit in containers. PDF subprocesses have `PDF_TIMEOUT_MS` and `maxBuffer` caps.
