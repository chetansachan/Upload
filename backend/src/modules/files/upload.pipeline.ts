import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import type { Logger } from 'pino';
import { fileTypeFromBuffer } from 'file-type';
import type { AppConfig } from '../../config/env';
import { ALLOWED_MIME, DENIED_MIME, declaredMimeMismatch, normalizeMime, type FileKind } from '../../config/mime';
import type { Db } from '../../db/client';
import type { FileStatus, ScanStatus } from '../../db/types';
import { AppError, Errors, isAppError } from '../../shared/errors';
import { canonicalJson, encryptSecret, generateSecret, hashRequest, sha256Hex } from '../../shared/crypto';
import { newId } from '../../shared/ids';
import { safeDisplayName } from '../../shared/filenames';
import { keys } from '../../storage/keys';
import type { StorageDriver } from '../../storage/types';
import { ByteLimit, HashTransform, IdleTimeout, Sniff } from '../../streams';
import type { QueueBundle } from '../../queues/queues';
import { enqueueTask } from '../../queues/producers';
import type { Metrics } from '../../plugins/metrics';
import { commitQuota, releaseQuota, reserveQuota, type Reservation } from '../quota/service';
import { insertFileWithJobs, jobsForFile, claimIdempotencyKey, getFile, releaseIdempotencyKey } from './repo';
import { resolveTaskNames } from './policy';
import { assertSafeWebhookUrl } from '../webhooks/ssrf-guard';

export interface UploadDeps {
  db: Db;
  storage: StorageDriver;
  config: AppConfig;
  queues: QueueBundle;
  metrics?: Metrics;
  logger?: Logger;
}

export interface UploadRequest {
  user: { id: string };
  source: Readable;
  filename?: string;
  declaredMime?: string | null;
  contentLength?: number;
  tasks?: string[];
  callbackUrl?: string;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

export interface UploadResult {
  fileId: string;
  status: FileStatus;
  webhookSecret?: string;
  replayed: boolean;
}

interface DetectedFile {
  mime: string;
  ext: string;
  kind: FileKind;
}

async function detectType(head: Buffer, declared: string | null): Promise<DetectedFile> {
  const detected = await fileTypeFromBuffer(head).catch(() => undefined);
  if (!detected) throw Errors.unsupportedMedia('Could not detect a supported file type');

  const mime = normalizeMime(detected.mime) ?? detected.mime;
  if (DENIED_MIME.has(mime)) throw Errors.unsupportedMedia(`Files of type ${mime} are not allowed`);

  const allowed = ALLOWED_MIME[mime];
  if (!allowed) throw Errors.unsupportedMedia(`Files of type ${mime} are not allowed`);

  const declaredNormalized = normalizeMime(declared);
  if (declaredMimeMismatch(declaredNormalized, mime)) {
    throw new AppError('MIME_MISMATCH', 415, `Declared type ${declaredNormalized} does not match detected type ${mime}`);
  }
  return { mime, ext: allowed.ext, kind: allowed.kind };
}

export async function performUpload(deps: UploadDeps, request: UploadRequest): Promise<UploadResult> {
  const { db, storage, config, queues, metrics, logger } = deps;
  const startedAt = Date.now();
  const maxBytes = config.MAX_FILE_BYTES;
  const contentLength = request.contentLength;

  if (contentLength !== undefined && Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw Errors.payloadTooLarge(`File exceeds the maximum size of ${maxBytes} bytes`);
  }

  const requestHash = hashRequest({
    filename: safeDisplayName(request.filename),
    declaredMime: normalizeMime(request.declaredMime),
    tasks: request.tasks ?? null,
    callbackUrl: request.callbackUrl ?? null,
  });

  let idempotencyClaimed = false;
  if (request.idempotencyKey) {
    const claim = await claimIdempotencyKey(db, request.user.id, request.idempotencyKey, requestHash);
    if (!claim.owned) {
      if (claim.requestHash !== requestHash) {
        request.source.resume();
        throw Errors.conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was reused with a different request');
      }
      if (!claim.fileId) {
        request.source.resume();
        throw Errors.conflict('IDEMPOTENCY_REQUEST_IN_PROGRESS', 'A request with this Idempotency-Key is in progress');
      }
      const existing = await getFile(db, claim.fileId);
      if (existing) {
        request.source.resume();
        return { fileId: existing.id, status: existing.status, replayed: true };
      }
    }
    idempotencyClaimed = true;
  }

  let callbackUrl: string | null = null;
  if (request.callbackUrl) {
    const safe = await assertSafeWebhookUrl(request.callbackUrl, {
      allowPrivate: config.WEBHOOK_ALLOW_PRIVATE,
      allowHttp: config.WEBHOOK_ALLOW_HTTP,
    });
    callbackUrl = safe.url.toString();
  }

  const reservationBytes = Math.min(contentLength ?? maxBytes, maxBytes);
  let reservation: Reservation;
  try {
    reservation = await reserveQuota(db, request.user.id, reservationBytes);
  } catch (error) {
    if (isAppError(error) && error.code === 'QUOTA_EXCEEDED') metrics?.quotaRejections.inc();
    if (idempotencyClaimed && request.idempotencyKey) {
      await releaseIdempotencyKey(db, request.user.id, request.idempotencyKey).catch(() => undefined);
    }
    throw error;
  }

  const fileId = newId();
  const storageKey = keys.original(request.user.id, fileId);
  const upload = storage.createUpload(storageKey, { contentType: normalizeMime(request.declaredMime) ?? undefined });
  const hash = new HashTransform();
  let detected: DetectedFile | null = null;

  const abortSource = () => request.source.destroy(new AppError('CLIENT_ABORTED', 499, 'Client aborted the upload'));
  if (request.signal) {
    if (request.signal.aborted) abortSource();
    else request.signal.addEventListener('abort', abortSource, { once: true });
  }

  try {
    await pipeline(
      request.source,
      new IdleTimeout(config.UPLOAD_IDLE_TIMEOUT_MS),
      new ByteLimit(maxBytes),
      new Sniff({
        bytes: 4100,
        onHead: async (head) => {
          detected = await detectType(head, request.declaredMime ?? null);
        },
      }),
      hash,
      upload.writable as unknown as NodeJS.WritableStream,
    );

    const { sizeBytes } = await upload.complete;
    if (sizeBytes === 0) throw Errors.badRequest('EMPTY_FILE', 'Uploaded file is empty');

    const detectedFile = detected as DetectedFile | null;
    if (!detectedFile) throw Errors.unsupportedMedia('Could not detect a supported file type');

    const scanEnabled = config.SCANNER !== 'noop';
    const scanStatus: ScanStatus = scanEnabled ? 'pending' : 'skipped';
    const tasks = resolveTaskNames({ requested: request.tasks, kind: detectedFile.kind, scanEnabled });
    const callbackSecret = callbackUrl ? generateSecret(24) : null;

    const jobs = tasks.map((task) => {
      const params = {};
      return { id: newId(), task, params, paramsHash: sha256Hex(canonicalJson(params)) };
    });

    await db.transaction().execute(async (tx) => {
      await insertFileWithJobs(tx, {
        id: fileId,
        ownerId: request.user.id,
        originalName: safeDisplayName(request.filename),
        declaredMime: normalizeMime(request.declaredMime),
        detectedMime: detectedFile.mime,
        ext: detectedFile.ext,
        sizeBytes,
        checksumSha256: hash.digest(),
        storageKey,
        scanStatus,
        callbackUrl,
        callbackSecretEnc: callbackSecret ? encryptSecret(callbackSecret, config.encryptionKey) : null,
        jobs,
      });
      await commitQuota(tx, reservation.id, fileId, sizeBytes);
      if (request.idempotencyKey) {
        await tx
          .updateTable('idempotency_keys')
          .set({ file_id: fileId })
          .where('user_id', '=', request.user.id)
          .where('key', '=', request.idempotencyKey)
          .execute();
      }
    });

    metrics?.uploads.inc({ status: 'accepted' });
    metrics?.uploadBytes.inc(sizeBytes);
    metrics?.uploadDuration.observe((Date.now() - startedAt) / 1000);

    try {
      const insertedJobs = await jobsForFile(db, fileId);
      for (const job of insertedJobs) {
        await enqueueTask(queues, job);
      }
    } catch (error) {
      // The upload is committed and is still recoverable by the sweeper.
      logger?.warn({ err: error, fileId }, 'Failed to enqueue processing jobs; sweeper will recover');
    }

    return {
      fileId,
      status: 'pending',
      replayed: false,
      ...(callbackSecret ? { webhookSecret: callbackSecret } : {}),
    };
  } catch (error) {
    metrics?.uploads.inc({ status: 'failed' });
    metrics?.uploadDuration.observe((Date.now() - startedAt) / 1000);
    await upload.abort().catch(() => undefined);
    await storage.delete(storageKey).catch(() => undefined);
    await releaseQuota(db, reservation.id).catch(() => undefined);
    if (idempotencyClaimed && request.idempotencyKey) {
      await releaseIdempotencyKey(db, request.user.id, request.idempotencyKey).catch(() => undefined);
    }

    if (isAppError(error)) throw error;
    if (request.signal?.aborted || (error as { code?: string })?.code === 'CLIENT_ABORTED') {
      throw new AppError('CLIENT_ABORTED', 499, 'Client aborted the upload');
    }
    if ((error as { code?: string })?.code === 'FST_REQ_FILE_TOO_LARGE') {
      throw Errors.payloadTooLarge(`File exceeds the maximum size of ${maxBytes} bytes`);
    }
    logger?.error({ err: error, fileId }, 'Upload pipeline failed');
    throw new AppError('UPLOAD_FAILED', 500, 'Upload failed');
  } finally {
    request.signal?.removeEventListener('abort', abortSource);
  }
}
