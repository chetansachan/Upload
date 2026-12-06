export type FileKind = 'image' | 'pdf';

export interface AllowedMime {
  ext: string;
  kind: FileKind;
}

export const ALLOWED_MIME: Record<string, AllowedMime> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'image/avif': { ext: 'avif', kind: 'image' },
  'application/pdf': { ext: 'pdf', kind: 'pdf' },
};

/** Script-bearing formats are rejected outright. */
export const DENIED_MIME = new Set(['image/svg+xml', 'text/html', 'application/xhtml+xml', 'image/x-icon']);

const MIME_ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'application/x-pdf': 'application/pdf',
  'application/acrobat': 'application/pdf',
  'applications/vnd.pdf': 'application/pdf',
  'text/pdf': 'application/pdf',
  'image/x-png': 'image/png',
};

export function normalizeMime(mime: string | undefined | null): string | null {
  if (!mime) return null;
  const base = mime.split(';')[0]?.trim().toLowerCase();
  if (!base) return null;
  return MIME_ALIASES[base] ?? base;
}

export function allowedMime(mime: string): AllowedMime | null {
  return ALLOWED_MIME[mime] ?? null;
}

export function isAllowedMime(mime: string): boolean {
  return mime in ALLOWED_MIME;
}

/**
 * A declared Content-Type is only advisory. We ignore the generic
 * `application/octet-stream` and reject explicit mismatches.
 */
export function declaredMimeMismatch(declared: string | null, detected: string): boolean {
  if (!declared) return false;
  const normalized = normalizeMime(declared);
  if (!normalized) return false;
  if (normalized === 'application/octet-stream' || normalized === 'binary/octet-stream') return false;
  return normalized !== normalizeMime(detected);
}
