# ADR 0002: Stream uploads through the API (MVP)

## Status
Accepted.

## Context
Clients must upload images/PDFs, but the API must not buffer them. Two options:

1. Presigned direct-to-S3 uploads: best at scale, but validation happens after the bytes land, requiring a quarantine prefix and a post-upload scan step.
2. Stream through the API: validates during the upload, costs API bandwidth and CPU for hashing, but keeps a single, strict admission path.

## Decision
Stream through the API for the MVP:
- `req.file()` (never `attachFieldsToBody` or `toBuffer`).
- `IdleTimeout` → `ByteLimit` → `Sniff` → `Sha256` → `StorageDriver.createUpload` sink.
- Quota reserved before streaming and committed authoritatively afterwards.

## Consequences
- Magic-byte and declared-MIME checks reject bad files before they reach permanent storage.
- Memory is bounded by the storage sink (`4 × 8 MiB` per upload with lib-storage), not by file size.
- API egress scales with upload volume; direct-to-S3 remains a stretch goal (`POST /uploads/presign` + `/complete` with a quarantine prefix).
- Multipart options are query parameters because fields after the file part are not visible to the handler.
