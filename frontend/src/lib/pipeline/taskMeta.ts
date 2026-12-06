const META: Record<string, { label: string; description: string }> = {
  scan: {
    label: 'Scan',
    description: 'Checks the file for malware before any other task runs.',
  },
  inspect: {
    label: 'Inspect',
    description: 'Reads image dimensions, format, orientation and alpha.',
  },
  thumbnail: {
    label: 'Thumbnails',
    description: 'Creates WebP thumbnails at 128, 320 and 640 pixels wide.',
  },
  compress: {
    label: 'Compress',
    description: 'Re-encodes the image to a smaller variant without replacing the original.',
  },
  pdf_info: {
    label: 'PDF info',
    description: 'Counts pages and records document metadata.',
  },
  pdf_text: {
    label: 'PDF text',
    description: 'Extracts selectable text into a plain-text artifact.',
  },
  pdf_preview: {
    label: 'PDF preview',
    description: 'Renders a WebP preview of the first page.',
  },
};

const PERMANENT_ERROR_CODES = new Set([
  'INFECTED',
  'PDF_ENCRYPTED',
  'PDF_CORRUPT',
  'PDF_NO_PAGES',
  'PDF_OUTPUT_TOO_LARGE',
  'IMAGE_DECODE_FAILED',
  'UNSUPPORTED_TYPE',
  'UNSUPPORTED_MEDIA_TYPE',
  'FILE_TOO_LARGE',
  'POPPLER_UNAVAILABLE',
]);

export function taskLabel(task: string): string {
  return META[task]?.label ?? task.replaceAll('_', ' ');
}

const GERUND: Record<string, string> = {
  scan: 'Checking for viruses',
  inspect: 'Reading the image',
  thumbnail: 'Making thumbnails',
  compress: 'Making a smaller copy',
  pdf_info: 'Reading the PDF',
  pdf_text: 'Extracting the text',
  pdf_preview: 'Rendering a preview',
};

/** Present-progressive label used in the "Working on now" list. */
export function taskGerund(task: string): string {
  return GERUND[task] ?? taskLabel(task);
}

export function taskDescription(task: string): string {
  return META[task]?.description ?? 'Processing task.';
}

export function isRetryableError(code: string | null | undefined): boolean {
  if (!code) return true;
  return !PERMANENT_ERROR_CODES.has(code);
}
