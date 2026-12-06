import { ProcessingError } from './errors';

export type FailureClass = 'retryable' | 'permanent';

const RETRYABLE_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  '40P01', // deadlock_detected
  '40001', // serialization_failure
  '53300', // too_many_connections
  '57P03', // cannot_connect_now
]);

const PERMANENT_CODES = new Set([
  'ENOENT',
  'EACCES',
  'EPERM',
  'EISDIR',
  'ENOTDIR',
  'INVALID_ARGUMENT',
  'NoSuchKey',
  'AccessDenied',
]);

export function classifyError(error: unknown): FailureClass {
  if (error instanceof ProcessingError) return error.permanent ? 'permanent' : 'retryable';

  const err = error as { code?: unknown; statusCode?: unknown; name?: unknown; message?: unknown } | null;
  if (!err) return 'retryable';

  if (typeof err.statusCode === 'number') {
    if (err.statusCode >= 400 && err.statusCode < 500) return 'permanent';
    return 'retryable';
  }

  if (typeof (err as { httpStatus?: unknown }).httpStatus === 'number') {
    return (err as { httpStatus: number }).httpStatus >= 500 ? 'retryable' : 'permanent';
  }

  if (typeof err.code === 'string') {
    if (PERMANENT_CODES.has(err.code)) return 'permanent';
    if (RETRYABLE_CODES.has(err.code)) return 'retryable';
  }

  if (typeof err.name === 'string' && /^(AbortError|TimeoutError)$/.test(err.name)) return 'retryable';
  if (typeof err.message === 'string' && /invalid input|unsupported image format|corrupt/i.test(err.message)) {
    return 'permanent';
  }
  return 'retryable';
}

export function errorCode(error: unknown): string {
  if (error instanceof ProcessingError) return error.code;
  const err = error as { code?: unknown; name?: unknown } | null;
  if (err && typeof err.code === 'string' && err.code.trim()) return err.code;
  if (err && typeof err.name === 'string' && err.name.trim()) return err.name;
  return 'UNKNOWN';
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 1000);
  return String(error).slice(0, 1000);
}

export function isUnrecoverable(error: unknown): boolean {
  return classifyError(error) === 'permanent';
}
