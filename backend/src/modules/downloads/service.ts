import type { Kysely } from 'kysely';
import type { AppConfig } from '../../config/env';
import type { DB } from '../../db/types';
import { addSeconds } from '../../shared/clock';
import { Errors } from '../../shared/errors';
import { contentDispositionHeader } from '../../shared/filenames';
import { signDownloadToken } from '../../shared/crypto';
import { storageKeyOf } from '../../storage/keys';
import type { StorageDriver } from '../../storage/types';
import { findArtifact, getOwnedFile } from '../files/repo';
import { parseVariant, variantLabel } from '../files/policy';

export interface DownloadDeps {
  db: Kysely<DB>;
  storage: StorageDriver;
  config: AppConfig;
}

export interface DownloadUrlRequest {
  fileId: string;
  ownerId: string;
  variant: string;
  expiresIn?: number;
  disposition?: 'attachment' | 'inline';
}

export interface ResolvedDownload {
  key: ReturnType<typeof storageKeyOf>;
  mime: string;
  filename: string;
  sizeBytes: number;
  checksum: string | null;
}

export async function resolveDownload(
  deps: DownloadDeps,
  request: DownloadUrlRequest,
): Promise<ResolvedDownload & { fileId: string }> {
  const parsed = parseVariant(request.variant);
  const file = await getOwnedFile(deps.db, request.fileId, request.ownerId);
  if (!file) throw Errors.notFound('FILE_NOT_FOUND', 'File not found');
  if (file.scan_status !== 'clean' && file.scan_status !== 'skipped') {
    throw Errors.forbidden('File has not passed virus scanning');
  }

  if (parsed.kind === 'original') {
    return {
      fileId: file.id,
      key: storageKeyOf(file.storage_key),
      mime: file.detected_mime,
      filename: file.original_name,
      sizeBytes: file.size_bytes,
      checksum: file.checksum_sha256,
    };
  }

  const artifact = await findArtifact(deps.db, file.id, parsed.kind, parsed.variant);
  if (!artifact) {
    throw Errors.notFound('ARTIFACT_NOT_FOUND', `No artifact exists for variant ${variantLabel(parsed)}`);
  }

  const ext = artifact.kind === 'text' ? 'txt' : artifact.mime.split('/')[1]?.split(';')[0] ?? 'bin';
  const baseName = file.original_name.replace(/\.[^.]+$/, '') || 'file';
  return {
    fileId: file.id,
    key: storageKeyOf(artifact.storage_key),
    mime: artifact.mime,
    filename: `${baseName}-${artifact.kind}-${artifact.variant}.${ext}`,
    sizeBytes: artifact.size_bytes,
    checksum: artifact.checksum,
  };
}

export async function createDownloadUrl(deps: DownloadDeps, request: DownloadUrlRequest) {
  const resolved = await resolveDownload(deps, request);
  const configured = request.expiresIn ?? deps.config.DEFAULT_URL_TTL_SECONDS;
  const expiresIn = Math.max(1, Math.min(configured, deps.config.MAX_URL_TTL_SECONDS));
  const disposition = request.disposition ?? 'attachment';
  const expiresAt = addSeconds(new Date(), expiresIn);

  const presigned = await deps.storage.presignGet(resolved.key, {
    expiresIn,
    filename: resolved.filename,
    contentType: resolved.mime,
    disposition,
  });

  const url =
    presigned ??
    (() => {
      const token = signDownloadToken(
        {
          fid: resolved.fileId,
          v: request.variant,
          oid: request.ownerId,
          exp: Math.floor(expiresAt.getTime() / 1000),
          disp: disposition,
        },
        deps.config.signingKeys,
      );
      return `${deps.config.PUBLIC_BASE_URL.replace(/\/$/, '')}/v1/d/${token}`;
    })();

  return {
    url,
    expiresIn,
    expiresAt: expiresAt.toISOString(),
    mime: resolved.mime,
    sizeBytes: resolved.sizeBytes,
    filename: resolved.filename,
    contentDisposition: contentDispositionHeader(resolved.filename, disposition),
  };
}

export interface ByteRange {
  start: number;
  end: number;
}

export function parseRange(header: string | undefined, size: number): ByteRange | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startRaw, endRaw] = match;
  if (!startRaw && !endRaw) return null;

  let start: number;
  let end: number;
  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startRaw);
    end = endRaw ? Number(endRaw) : size - 1;
  }
  if (!Number.isInteger(start) || !Number.isInteger(end)) return null;
  if (start < 0 || end < start || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}
