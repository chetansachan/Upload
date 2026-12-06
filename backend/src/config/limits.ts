import type { FileKind } from './mime';

export const THUMBNAIL_WIDTHS = [128, 320, 640] as const;

export const TASKS_BY_KIND: Record<FileKind, readonly string[]> = {
  image: ['inspect', 'thumbnail', 'compress'],
  pdf: ['pdf_info', 'pdf_text', 'pdf_preview'],
};

export const TASK_RETRY: Record<string, { attempts: number; baseDelayMs: number }> = {
  scan: { attempts: 3, baseDelayMs: 2000 },
  inspect: { attempts: 4, baseDelayMs: 1000 },
  thumbnail: { attempts: 4, baseDelayMs: 2000 },
  compress: { attempts: 4, baseDelayMs: 2000 },
  pdf_info: { attempts: 3, baseDelayMs: 2000 },
  pdf_text: { attempts: 3, baseDelayMs: 2000 },
  pdf_preview: { attempts: 3, baseDelayMs: 2000 },
};

export const TASK_TIMEOUT_MS: Record<string, number> = {
  scan: 60_000,
  inspect: 60_000,
  thumbnail: 120_000,
  compress: 120_000,
  pdf_info: 30_000,
  pdf_text: 60_000,
  pdf_preview: 60_000,
};

export const DEFAULT_TASKS = {
  image: ['inspect', 'thumbnail', 'compress'],
  pdf: ['pdf_info', 'pdf_text', 'pdf_preview'],
} as const;

export const TERMINAL_FILE_STATUSES = new Set(['done', 'failed', 'rejected', 'deleted']);
