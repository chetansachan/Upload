import { describe, expect, it } from 'vitest';
import { AppError, ProcessingError } from '../../src/shared/errors';
import { classifyError, errorCode, errorMessage } from '../../src/shared/retry';

describe('retry classification', () => {
  it('treats permanent ProcessingErrors as permanent', () => {
    expect(classifyError(new ProcessingError('PDF_CORRUPT', 'bad pdf', true))).toBe('permanent');
  });

  it('treats transient ProcessingErrors as retryable', () => {
    expect(classifyError(new ProcessingError('PDF_TIMEOUT', 'timeout', false))).toBe('retryable');
  });

  it('maps 4xx AppErrors to permanent and 5xx to retryable', () => {
    expect(classifyError(new AppError('BAD', 400, 'bad'))).toBe('permanent');
    expect(classifyError(new AppError('NOT_FOUND', 404, 'nope'))).toBe('permanent');
    expect(classifyError(new AppError('INTERNAL', 500, 'boom'))).toBe('retryable');
    expect(classifyError(new AppError('UNAVAILABLE', 503, 'later'))).toBe('retryable');
  });

  it('maps known socket and postgres codes', () => {
    expect(classifyError(Object.assign(new Error('socket'), { code: 'ECONNRESET' }))).toBe('retryable');
    expect(classifyError(Object.assign(new Error('deadlock'), { code: '40P01' }))).toBe('retryable');
    expect(classifyError(Object.assign(new Error('missing'), { code: 'ENOENT' }))).toBe('permanent');
  });

  it('treats abort/timeout names as retryable', () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(classifyError(abort)).toBe('retryable');
  });

  it('is conservative for unknown errors', () => {
    expect(classifyError(new Error('something odd'))).toBe('retryable');
    expect(classifyError('string error')).toBe('retryable');
  });

  it('extracts a stable error code', () => {
    expect(errorCode(new ProcessingError('PDF_CORRUPT', 'bad', true))).toBe('PDF_CORRUPT');
    expect(errorCode(Object.assign(new Error('x'), { code: 'ECONNRESET' }))).toBe('ECONNRESET');
    expect(errorCode(new Error('x'))).toBe('Error');
  });

  it('truncates error messages', () => {
    expect(errorMessage(new Error('x'.repeat(5000))).length).toBe(1000);
  });
});
