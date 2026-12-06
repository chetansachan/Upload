# Security

## Upload validation

- **Magic bytes first.** `file-type` inspects up to 4,100 bytes buffered by `Sniff`; everything else streams through untouched. The allowlist is JPEG, PNG, WebP, GIF, AVIF and PDF.
- **Declared type is advisory.** `application/octet-stream` is ignored; explicit mismatches (`image/png` declared, JPEG bytes) are rejected with `415 MIME_MISMATCH`. Aliases (`image/jpg`) are normalized.
- **SVG/HTML are rejected** because they execute in a browser context.
- **Filenames never reach storage.** Keys are `uploads/<ownerUuid>/<fileUuid>/original`. Display names are sanitized, `..` removed, control characters stripped, capped at 200 chars, and encoded with RFC 6266 for download headers.
- **Size is enforced while streaming** by the multipart limit and an independent `ByteLimit`; a lying `Content-Length` cannot exceed quota because commit performs an authoritative conditional update.
- **Polyglots** that pass the header check are handled by real decode/parse in the worker under pixel, page, time and output limits.

## Access control

- Global `onRequest` auth with an explicit public allowlist (health, docs, metrics, auth, token downloads). Role checks come from route config (`roles: ['admin']`).
- Every file route filters by `owner_id`; another user's file yields `404`, not `403`, to avoid existence leaks.
- Download URLs are short-lived: default 300 s, hard maximum `MAX_URL_TTL_SECONDS`. Tokens are HMAC-SHA256 over `kid.payload`, verified in constant time; signing keys support rotation by `kid`.

## Safe content delivery

- `X-Content-Type-Options: nosniff`
- `Content-Disposition: attachment` by default (images may be `inline`)
- `Content-Security-Policy: sandbox` on downloads
- `Cache-Control: private, no-store`
- Serve downloads from a separate cookie-less domain in production so uploaded content cannot read application sessions.

## Webhooks

- Registration validates the URL: absolute, `https` (http only when explicitly enabled for dev), no credentials/fragments, standard ports unless private targets are allowed, DNS resolved and every address checked against private/loopback/link-local/metadata/reserved ranges.
- Delivery repeats the check and additionally uses an undici `Agent` with a custom `lookup` that rejects blocked addresses **at connect time**, defeating DNS rebinding. Redirects are not followed. Responses are capped at 2 KiB of telemetry.
- Payload signing: `X-Signature: t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`. Receivers should verify the HMAC and reject timestamps outside their tolerance. `X-Event-Id` supports receiver-side idempotency.
- Secrets are generated server-side, returned once, and stored AES-256-GCM encrypted (`enc:v1:<iv>:<tag>:<ciphertext>`).
- `410 Gone` disables an endpoint immediately; 10 consecutive final failures disable it. Every attempt is stored.

## Infrastructure

- Non-root containers, `no-new-privileges`, read-only root filesystem with a `/tmp` tmpfs, worker includes poppler.
- Redis: `noeviction`, AOF. MinIO/S3: use a prefix-scoped IAM policy in production.
- pino redacts authorization/cookie headers, passwords, secrets and refresh tokens.
- Secrets are env-only; `.env` is gitignored.

## Known gaps

- Rate limiting is per API instance (in-memory). Use a shared store for a hard global limit.
- No envelope encryption for originals; use SSE-KMS on S3 in production.
- ClamAV scanning is opt-in (`SCANNER=clamav`); the default scanner marks files `skipped`.
