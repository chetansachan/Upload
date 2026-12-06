# Fileflow — streaming file service + console

**Live:** <https://fileflow-5r4l.onrender.com>

Hosted on Render's free tier - the first request after the service has been idle takes about 30 seconds to wake.


A two-package monorepo:

```
backend/   Fastify 5 API + BullMQ worker + Postgres/Redis/S3 (see backend/README.md)
frontend/  React + TypeScript console with upload engine, pipeline UI, mocks, tests
```

## Quick start

### 1. Backend (Docker Compose)

```bash
cd backend
cp .env.example .env
docker compose up --build
```

API `http://localhost:3000` · Swagger `/docs` · MinIO console `http://localhost:9001`.

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

The console starts with MSW mocks and a processing simulator (`user@example.com` / `password123`, admin `admin@example.com` / `password123`). To use the real API:

```bash
VITE_USE_MOCKS=false VITE_API_URL=http://localhost:3000 npm run dev
```

Get CORS-friendly same-origin access by pointing `VITE_API_URL=/api` and letting Vite proxy `/api → http://localhost:3000`.

### The console

The UI is a single-column console: a 232px sidebar (brand, Home / Files / Uploads / Webhooks / Usage / Admin / Settings, live storage meter, account menu) and a routed page in a 1128px content column on a warm-paper background. Cobalt is reserved for primary actions, links and the active nav item.

| Screen | What it does |
|---|---|
| Home | drop zone, storage card, "file needs your attention" banner, "Working on now" with the live task and step count, "Recent files" with one-click retry |
| Files | search, type/status filters, sorting, grid or list view, multi-select bulk delete |
| File | compare original vs compressed, version grid, "What we did" summary, 5-minute share link, developer details (pipeline, artifacts, metadata, JSON) |
| Uploads | client upload queue with progress, speed/ETA, pause, retry, cancel, offline handling |
| Webhooks / Usage / Admin / Settings | deliveries and secrets, quota breakdown, queue health and dead letters, profile and preferences |

Status is always text plus colour — **Queued**, **Processing**, **Ready**, **Needs attention**, **Rejected** — and every id, URL and error string is rendered as text.

## Tests

```bash
# backend (Docker required for integration suites)
cd backend
npm run typecheck && npm run lint
npm run test:unit
npm run test:integration && npm run test:security && npm run test:failure && npm run test:e2e
npm run build

# frontend
cd frontend
npm run typecheck && npm run lint
npm run test:unit && npm run test:component && npm run test:integration
npm run test:e2e     # npx playwright install chromium once
npm run build
```

Backend: 135 unit + 7 integration + 18 security + 4 failure/recovery + 6 e2e tests (PDF test needs `poppler-utils`), plus opt-in load and ClamAV suites.

Frontend: 101 unit/component/integration tests (65 unit, 28 component, 8 integration) plus 10 Playwright specs for auth, the upload lifecycle, file filters and selection, reduced motion, forced colours, and 320 px reflow.

## Documentation

- `backend/docs/architecture.md`, `state-machine.md`, `security.md`, `runbook.md`, ADRs
- `frontend/README.md` for the upload engine, signed-URL strategy, polling, motion, tokens, and API asks

## Deliberate deviations

- Backend: no `bull-board` (JSON queue stats), per-upload webhook secret column, npm lockfile, small SQL migrator instead of node-pg-migrate.
- Frontend: no Storybook; hand-written API contract types; refresh token in `sessionStorage` until the backend sets an httpOnly cookie; grid uses "Load more" while the list is virtualized.
