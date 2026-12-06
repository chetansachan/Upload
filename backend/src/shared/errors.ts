export class AppError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(code: string, httpStatus: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * Errors thrown by task handlers. `permanent` errors are never retried
 * (BullMQ `UnrecoverableError`); transient ones are retried with backoff.
 */
export class ProcessingError extends Error {
  readonly code: string;
  readonly permanent: boolean;

  constructor(code: string, message: string, permanent: boolean) {
    super(message);
    this.name = 'ProcessingError';
    this.code = code;
    this.permanent = permanent;
  }
}

export const Errors = {
  unauthorized: (message = 'Authentication required') => new AppError('UNAUTHORIZED', 401, message),
  forbidden: (message = 'Forbidden') => new AppError('FORBIDDEN', 403, message),
  notFound: (code = 'NOT_FOUND', message = 'Resource not found') => new AppError(code, 404, message),
  conflict: (code = 'CONFLICT', message = 'Conflict') => new AppError(code, 409, message),
  badRequest: (code = 'BAD_REQUEST', message = 'Bad request') => new AppError(code, 400, message),
  unsupportedMedia: (message = 'Unsupported file type') => new AppError('UNSUPPORTED_MEDIA_TYPE', 415, message),
  payloadTooLarge: (message = 'File too large') => new AppError('FILE_TOO_LARGE', 413, message),
  quotaExceeded: (remainingBytes: number) =>
    new AppError('QUOTA_EXCEEDED', 403, 'Storage quota exceeded', { remainingBytes }),
  internal: (message = 'Internal server error') => new AppError('INTERNAL_ERROR', 500, message),
};
