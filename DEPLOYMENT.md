# Deployment

Hosted on [Render](https://render.com) free plan, region `oregon`, as **one** container:

| | |
| --- | --- |
| Service | `fileflow` (Docker web service) |
| Console | https://fileflow-5r4l.onrender.com |
| API | same origin under `/v1` · Swagger at `/docs` |
| Health | `/health/live`, `/health/ready` |

## Demo accounts

| Account | Password | Role |
| --- | --- | --- |
| `user@example.com` | `password123` | user |
| `admin@example.com` | `password123` | admin |

Seeded with `backend/scripts/seed.ts` against the hosted database.

## What runs inside the container

`deploy/Dockerfile` builds the console (vite, real API, no MSW) and the service (tsup: `server`, `worker`, `migrate-cli`), then `deploy/start.sh` starts:

1. `redis-server` on `127.0.0.1:6379` (`noeviction`, required by BullMQ; 64 MB cap).
2. `node dist/migrate-cli.js` - applies `migrations/001_init.sql` before anything serves traffic.
3. `node dist/server.js` on `127.0.0.1:3000` (Render's `$PORT` belongs to nginx).
4. `node dist/worker.js` - BullMQ queues `image`, `pdf`, `scan`, `webhook`, `maintenance`.
5. nginx on `$PORT`: serves the console, proxies `/v1`, `/health`, `/docs`, `/metrics` to the API with `proxy_request_buffering off`, so uploads stream straight through.

External dependency: **Neon PostgreSQL** (`uploaddb`, `?sslmode=require`), used for metadata, quotas and jobs. Redis and object storage are in-container.

## Environment variables

| Key | Value |
| --- | --- |
| `DATABASE_URL` | Neon connection string, `?sslmode=require` |
| `JWT_SECRET` | 48-character secret |
| `URL_SIGNING_KEYS` | `prod-1:<40-character secret>` |
| `NODE_ENV` | `production` |
| `LOG_LEVEL` | `info` |
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `STORAGE_DRIVER` | `local` (files land in `/app/.data/storage`) |
| `PUBLIC_BASE_URL` | `https://fileflow-5r4l.onrender.com` (used to build signed download URLs) |
| `CORS_ORIGIN` | `https://fileflow-5r4l.onrender.com` |
| `SCANNER` | `noop` (ClamAV is not deployed) |

### Storage is ephemeral

The free plan has no persistent disk, so uploaded **blobs** live in the container filesystem and disappear when the service restarts, redeploys or wakes from sleep. Metadata rows stay in Postgres, so old files will show up with missing content. Set `STORAGE_DRIVER=s3` plus the `S3_*` variables (any S3-compatible bucket, e.g. Cloudflare R2 free tier) to make uploads durable.

## Verification

```bash
curl -s https://fileflow-5r4l.onrender.com/health/ready   # database/redis/storage true

TOKEN=$(curl -s -X POST https://fileflow-5r4l.onrender.com/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"user@example.com","password":"password123"}' | jq -r .token)

# upload + pipeline
curl -s -X POST 'https://fileflow-5r4l.onrender.com/v1/files?tasks=inspect,thumbnail,compress' \
  -H "authorization: Bearer $TOKEN" -F 'file=@image.png;type=image/png'
curl -s -H "authorization: Bearer $TOKEN" \
  https://fileflow-5r4l.onrender.com/v1/files/<id>          # jobs: inspect/thumbnail/compress -> done
curl -s -H "authorization: Bearer $TOKEN" \
  https://fileflow-5r4l.onrender.com/v1/files/<id>/download-url
```

Free instances sleep when idle; the first request afterwards takes 30-60 seconds. The URL does not expire.
