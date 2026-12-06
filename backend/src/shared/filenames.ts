import contentDisposition from 'content-disposition';
import sanitizeFilename from 'sanitize-filename';

export function safeDisplayName(input: string | undefined | null): string {
  const sanitized = sanitizeFilename(input ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\.\./g, '')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const fallback = sanitized || 'upload';
  return fallback.length > 200 ? fallback.slice(0, 200) : fallback;
}

export function contentDispositionHeader(
  filename: string,
  disposition: 'attachment' | 'inline' = 'attachment',
): string {
  return contentDisposition(safeDisplayName(filename), { type: disposition });
}
