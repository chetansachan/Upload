# Fileflow Console — frontend

React 18 + TypeScript + Vite console for the File Upload and Processing Service. It streams uploads through the API with `XMLHttpRequest`, tracks server-side processing through adaptive polling, and visualizes the image/PDF pipeline with GSAP.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173 — MSW mocks are on by default in dev
```

Use the seeded accounts:

| Email | Password | Role |
|---|---|---|
| `user@example.com` | `password123` | user |
| `admin@example.com` | `password123` | admin |

Against the real backend:

```bash
# backend/docker-compose.yml, then:
VITE_USE_MOCKS=false VITE_API_URL=http://localhost:3000 npm run dev
```

`npm run build` and `npm run preview` use the same configuration; set `VITE_USE_MOCKS=true` to build a standalone demo.

## Architecture

```
UploadManager (framework-agnostic) ──XHR──► POST /v1/files
        │ progress / retry / cancel / offline / quota
        ▼
Zustand vanilla store ── useUploadRecords ──► Upload tray + /uploads

TanStack Query
  ['files','active']  ── polls non-terminal files (2 s → 5 s after 30 s)
  ['file', id]        ── detail polling, cache patched into lists
  ['signed-url', …]   ── expiry-aware URL cache (refresh 30 s early)
  ['webhooks'], ['usage'], ['admin', …]

Pipeline graph (pure) ──► PipelineGraph + accessible text statuses
GSAP (geometry only) ──► progress glide, node pops, route fades, demo
```

### Upload engine (`src/lib/uploads`)

- Concurrency-limited queue with `queued → validating → uploading → accepted` plus `retrying`, `paused`, `failed`, `rejected`, `canceled`.
- `XMLHttpRequest` for reliable upload progress; option fields are appended **before** the file part, and are also sent as query parameters for Fileflow's API.
- One `Idempotency-Key` per logical upload, reused across retries.
- Error matrix: network/5xx/429 (retry with backoff or `Retry-After`), 401 (refresh once), 413/415/422 and quota (permanent; quota pauses the rest of the batch), 409 in-progress (retry).
- Offline pauses active/queued tasks and resumes them on `online`; `beforeunload` warns while uploading.
- Progress writes are throttled to ~100 ms; speed uses an EMA and ETA = remaining ÷ speed.
- Files are never read into JS memory for the production transport.

### Two-phase status

`accepted` means the server returned `202`. The UI then reads `GET /v1/files/:id` (or the active list) and only shows **Done/Failed** when the server says so. The pipeline graph exposes per-task attempts, error codes, retry countdowns, and partial results.

### Signed URLs

- URLs are cached in memory only, refreshed 30 s before expiry, never persisted or logged.
- `<SignedImage>` retries once on `error`, then falls back to a type icon.
- Downloads always request a fresh URL on click; share-link popovers state the expiry and warn that anyone with the link can download the file.
- `<img>` elements use `referrerPolicy="no-referrer"`.

### Motion

- `src/motion/tokens.ts` is generated from `design-system/tokens/tokens.json` (base 320 ms, slow 560 ms, staggered at 24 ms capped at 240 ms).
- GSAP animates geometry/opacity only; colours stay in token-driven CSS.
- `prefers-reduced-motion` and the Settings preference skip transforms and loops; progress and countdowns remain numeric.
- Progress uses `gsap.quickTo`, never a tween per progress event.

## Design system

- `design-system/tokens/tokens.json` → `npm run tokens` → `src/styles/tokens.css` + `src/motion/tokens.ts`.
- Semantic aliases only; primary buttons use strong fill + raised border + inverse label.
- `npm run contrast` verifies required pairs (≥ 4.5:1) and documents the prohibited pairs (white on raised, secondary/link on strong).
- `npm run lint:tokens` rejects raw hex colours outside `tokens.css`; `npm run lint:motion` rejects numeric GSAP timing literals outside `src/motion/`.

## Testing

```bash
npm run typecheck
npm run lint
npm run test:unit          # upload engine, validation, pipeline, formatting, tokens
npm run test:component     # components + axe-core checks
npm run test:integration   # MSW + processing simulator, real page flows
npm run test:e2e           # Playwright (requires npx playwright install chromium)
```

Current coverage: 89 unit/component tests, 8 integration tests, and Playwright specs for auth, upload lifecycle, library filters/selection, reduced motion, forced colours, and 320 px reflow.

The mock backend (`src/mocks`) mirrors the Fastify API, validates magic bytes, enforces quota, returns signed URLs, and advances jobs through `pending → processing → done/failed` on timers. Tune it with `setSimulatorConfig({ stepMs, failTask, failCode })`.

## Security notes

- API strings are rendered as text; no `dangerouslySetInnerHTML`.
- Client validation is UX only; the server is authoritative.
- Access tokens live in memory; the refresh token is in `sessionStorage` because the current backend returns it in JSON rather than an httpOnly cookie. Moving it to a cookie requires a backend change.
- The nginx image ships a strict CSP, `nosniff`, `DENY` framing, and a separate cache policy for hashed assets.

## Backend contract this UI benefits from

Already required: `202 + Location`, stable problem `code`s, `Idempotency-Key`, `Retry-After`, `Idempotency-Replayed`, job `attempts/maxAttempts/nextRetryAt`, quotas.

Still an ask (mocked in the UI): one batch poll for active files, `thumbnailUrl`/`thumbnailExpiresAt` on list items, quantized signed-URL expiry windows, and a usable server `Date` header for countdown skew. The frontend supports `thumbnailUrl` today and falls back to per-card signed URLs.

## Known gaps

- No Storybook setup (component states are covered by Testing Library + snapshots-free assertions and axe).
- API types are hand-written contract types in `src/lib/api/types.ts`; they mirror the backend and are structured so `openapi-typescript` can replace them.
- No SSE progress stream yet; polling is isolated in `src/lib/query` so it can be swapped.
- Library grid uses windowed loading + "Load more"; the list view is virtualized with TanStack Virtual.
