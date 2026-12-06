import { describe, expect, it } from 'vitest';
import { parseProblem, problemMessage, retryAfterSeconds } from '../../src/lib/api/problem';

describe('parseProblem', () => {
  it('parses an RFC 9457 problem body', () => {
    const problem = parseProblem(
      413,
      JSON.stringify({
        type: 'about:blank',
        title: 'File too large',
        status: 413,
        detail: 'The file exceeds 5 MB',
        code: 'FILE_TOO_LARGE',
        requestId: 'req-1',
      }),
    );
    expect(problem).toMatchObject({
      code: 'FILE_TOO_LARGE',
      detail: 'The file exceeds 5 MB',
      status: 413,
      requestId: 'req-1',
    });
  });

  it('falls back for non-JSON bodies', () => {
    const problem = parseProblem(502, 'Bad gateway');
    expect(problem.code).toBe('HTTP_ERROR');
    expect(problem.detail).toBe('Bad gateway');
  });

  it('maps 401 to UNAUTHORIZED', () => {
    expect(parseProblem(401, '').code).toBe('UNAUTHORIZED');
  });
});

describe('problemMessage', () => {
  it('explains common upload failures with a next step', () => {
    expect(problemMessage({ type: '', title: '', status: 413, detail: '', code: 'FILE_TOO_LARGE' })).toMatch(/smaller file/i);
    expect(problemMessage({ type: '', title: '', status: 415, detail: '', code: 'UNSUPPORTED_MEDIA_TYPE' })).toMatch(/JPEG/i);
    expect(
      problemMessage({ type: '', title: '', status: 403, detail: '', code: 'QUOTA_EXCEEDED', remainingBytes: 1024 }),
    ).toMatch(/1 KB left/);
    expect(problemMessage({ type: '', title: '', status: 429, detail: '', code: 'RATE_LIMITED' })).toMatch(/resume/i);
    expect(problemMessage({ type: '', title: '', status: 400, detail: '', code: 'PDF_ENCRYPTED' })).toMatch(/password/i);
    expect(problemMessage({ type: '', title: '', status: 400, detail: '', code: 'WEBHOOK_URL_BLOCKED' })).toMatch(/private/i);
  });

  it('falls back to the server detail', () => {
    expect(
      problemMessage({ type: '', title: '', status: 500, detail: 'Something specific', code: 'UNKNOWN' }),
    ).toBe('Something specific');
  });
});

describe('retryAfterSeconds', () => {
  it('parses delta seconds', () => {
    expect(retryAfterSeconds('12')).toBe(12);
  });

  it('parses an HTTP date', () => {
    const date = new Date(Date.now() + 5000).toUTCString();
    const seconds = retryAfterSeconds(date);
    expect(seconds).toBeGreaterThanOrEqual(4);
    expect(seconds).toBeLessThanOrEqual(6);
  });

  it('returns undefined for missing or invalid values', () => {
    expect(retryAfterSeconds(null)).toBeUndefined();
    expect(retryAfterSeconds('not a date')).toBeUndefined();
  });
});
