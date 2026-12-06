import type { FileStatus } from './api/types';

export type TileTone = 'image' | 'mint' | 'pdf' | 'bad' | 'sand';

export interface FileTileSpec {
  label: string;
  tone: TileTone;
}

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']);

function extensionOf(name: string, mime: string): string {
  const fromName = /\.([a-z0-9]+)$/i.exec(name.trim())?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const fromMime = mime.split('/')[1]?.split('+')[0]?.toLowerCase();
  if (fromMime === 'jpeg') return 'jpg';
  return fromMime ?? '';
}

/**
 * Tile label + tint for a file. Stable per extension so the same file type always
 * gets the same colour, which is what makes the lists scannable.
 */
export function fileTile(mime: string, name: string, status?: FileStatus): FileTileSpec {
  const extension = extensionOf(name, mime);
  const label = extension ? extension.slice(0, 4).toUpperCase() : 'FILE';

  if (status === 'failed' || status === 'rejected') return { label, tone: 'bad' };
  if (extension === 'pdf' || mime === 'application/pdf') return { label: 'PDF', tone: 'pdf' };
  if (extension === 'png') return { label: 'PNG', tone: 'image' };
  if (extension === 'jpg' || extension === 'jpeg') return { label: 'JPG', tone: 'mint' };
  if (IMAGE_EXTENSIONS.has(extension)) return { label, tone: 'sand' };
  return { label: extension ? label : 'FILE', tone: 'sand' };
}

/** Human label used under a file name: "Image", "PDF", "File". */
export function kindLabel(mime: string): string {
  if (mime === 'application/pdf') return 'PDF';
  if (mime.startsWith('image/')) return 'Image';
  return 'File';
}
