import type { Usage } from '../api/types';

export const MAX_FILE_BYTES = (() => {
  const configured = Number(import.meta.env.VITE_MAX_FILE_BYTES);
  return Number.isFinite(configured) && configured > 0 ? configured : 52_428_800;
})();

export const ALLOWED_MIME: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'application/pdf',
]);

export const ACCEPT_ATTRIBUTE =
  '.jpg,.jpeg,.png,.webp,.gif,.avif,.pdf,image/jpeg,image/png,image/webp,image/gif,image/avif,application/pdf';

export interface UploadLimits {
  maxFileBytes: number;
  remainingBytes: number;
  allowedMime: ReadonlySet<string>;
}

export function defaultLimits(remainingBytes = Number.POSITIVE_INFINITY): UploadLimits {
  return { maxFileBytes: MAX_FILE_BYTES, remainingBytes, allowedMime: ALLOWED_MIME };
}

export function limitsFromUsage(usage: Usage | undefined): UploadLimits {
  if (!usage) return defaultLimits();
  return defaultLimits(Math.max(0, usage.quotaBytes - usage.usedBytes - usage.reservedBytes));
}
