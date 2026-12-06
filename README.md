# Fileflow — streaming file service + console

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

Frontend: 89 unit/component + 8 integration tests, plus Playwright specs for auth, upload lifecycle, library filters, reduced motion, forced colours, and 320 px reflow.

## Documentation

- `backend/docs/architecture.md`, `state-machine.md`, `security.md`, `runbook.md`, ADRs
- `frontend/README.md` for the upload engine, signed-URL strategy, polling, motion, tokens, and API asks

## Deliberate deviations

- Backend: no `bull-board` (JSON queue stats), per-upload webhook secret column, npm lockfile, small SQL migrator instead of node-pg-migrate.
- Frontend: no Storybook; hand-written API contract types; refresh token in `sessionStorage` until the backend sets an httpOnly cookie; grid uses "Load more" while the list is virtualized.
