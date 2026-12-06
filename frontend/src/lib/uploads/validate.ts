import type { UploadLimits } from './limits';

export type Detection = { mime: string } | undefined;
export type Detector = (blob: Blob) => Promise<Detection>;

function sniffSignature(head: Uint8Array): string | undefined {
  const startsWith = (...expected: number[]) => expected.every((value, index) => head[index] === value);
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  const ascii = (start: number, end: number) => String.fromCharCode(...head.subarray(start, end));
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(4, 8) === 'ftyp' && (ascii(8, 12) === 'avif' || ascii(8, 12) === 'avis')) return 'image/avif';
  return undefined;
}

export const detectFileType: Detector = async (blob) => {
  try {
    const { fileTypeFromBlob } = await import('file-type');
    const detected = await fileTypeFromBlob(blob);
    if (detected) return { mime: detected.mime };
  } catch {
    // Some bundlers/realm combinations cannot run file-type; fall through to
    // the signature check, which mirrors the server's magic-byte allowlist.
  }
  try {
    const head = new Uint8Array(await blob.slice(0, 64).arrayBuffer());
    const mime = sniffSignature(head);
    return mime ? { mime } : undefined;
  } catch {
    return undefined;
  }
};

export interface ValidationInput {
  file: File;
  limits: UploadLimits;
  detect?: Detector;
}

export type ValidationResult =
  | { ok: true; mime: string }
  | { ok: false; code: string; message: string };

const GENERIC_TYPES = new Set(['application/octet-stream', 'binary/octet-stream', '']);

function normalizeMime(mime: string | undefined): string {
  return (mime ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
}

export async function validateFile(input: ValidationInput): Promise<ValidationResult> {
  const { file, limits } = input;
  const detect = input.detect ?? detectFileType;

  if (!file || file.size === 0) {
    return { ok: false, code: 'EMPTY_FILE', message: 'This file is empty. Choose a non-empty file.' };
  }

  if (file.size > limits.maxFileBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: 'This file is larger than the upload limit. Choose a smaller file.',
    };
  }

  if (file.size > limits.remainingBytes) {
    return {
      ok: false,
      code: 'QUOTA_EXCEEDED',
      message: 'Not enough storage for this file. Manage storage to free space.',
    };
  }

  const detected = await detect(file.slice(0, 4100));
  if (!detected) {
    return {
      ok: false,
      code: 'UNSUPPORTED_TYPE',
      message: 'This type is not supported. Upload JPEG, PNG, WebP, GIF, or PDF files.',
    };
  }

  const mime = normalizeMime(detected.mime);
  if (!limits.allowedMime.has(mime)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_TYPE',
      message: 'This type is not supported. Upload JPEG, PNG, WebP, GIF, or PDF files.',
    };
  }

  const declared = normalizeMime(file.type);
  if (!GENERIC_TYPES.has(declared) && declared !== mime) {
    return {
      ok: false,
      code: 'TYPE_MISMATCH',
      message: 'The file contents do not match its declared type. Try uploading the original file.',
    };
  }

  return { ok: true, mime };
}
