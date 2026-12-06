import type { ProblemDetails } from './types';
import { formatBytes } from '../format';

export function parseProblem(status: number, body: string, fallbackTitle = 'Request failed'): ProblemDetails {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      return {
        type: typeof parsed.type === 'string' ? parsed.type : 'about:blank',
        title: typeof parsed.title === 'string' ? parsed.title : fallbackTitle,
        status: typeof parsed.status === 'number' ? parsed.status : status,
        detail: typeof parsed.detail === 'string' ? parsed.detail : fallbackTitle,
        code: typeof parsed.code === 'string' ? parsed.code : 'HTTP_ERROR',
        requestId: typeof parsed.requestId === 'string' ? parsed.requestId : undefined,
        ...parsed,
      };
    }
  } catch {
    // Non-JSON error body.
  }
  return {
    type: 'about:blank',
    title: fallbackTitle,
    status,
    detail: body || `HTTP ${status}`,
    code: status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR',
  };
}

export function retryAfterSeconds(header: string | null | undefined): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return undefined;
}

export function problemMessage(problem: ProblemDetails): string {
  const remaining = problem.remainingBytes;
  switch (problem.code) {
    case 'FILE_TOO_LARGE':
      return problem.detail || 'This file is larger than the upload limit. Choose a smaller file.';
    case 'UNSUPPORTED_MEDIA_TYPE':
    case 'UNSUPPORTED_TYPE':
      return problem.detail || 'This type is not supported. Upload JPEG, PNG, WebP, GIF, or PDF files.';
    case 'TYPE_MISMATCH':
    case 'MIME_MISMATCH':
      return 'The file contents do not match its declared type. Try uploading the original file.';
    case 'EMPTY_FILE':
      return 'This file is empty. Choose a non-empty file.';
    case 'QUOTA_EXCEEDED':
      return typeof remaining === 'number'
        ? `Not enough storage: ${formatBytes(remaining)} left. Manage storage to free space.`
        : 'Not enough storage for this file. Manage storage to free space.';
    case 'RATE_LIMITED':
      return 'Too many uploads. Uploads resume automatically in a moment.';
    case 'PDF_ENCRYPTED':
      return 'This PDF is password-protected, so it cannot be processed. Remove the password and upload it again.';
    case 'PDF_CORRUPT':
    case 'IMAGE_DECODE_FAILED':
      return 'We could not read this file. It may be damaged.';
    case 'INFECTED':
      return 'This file was rejected by the virus scan.';
    case 'WEBHOOK_URL_BLOCKED':
      return 'That URL points to a private or unsupported address. Use a public https URL.';
    case 'WEBHOOK_URL_INSECURE':
      return 'Webhook URLs must use https.';
    case 'URL_EXPIRED':
      return 'This link expired. Create a new one.';
    case 'UNAUTHORIZED':
      return 'Your session expired. Sign in again.';
    case 'INVALID_CREDENTIALS':
      return problem.detail || 'Invalid email or password.';
    case 'FORBIDDEN':
      return 'You do not have access to this resource.';
    case 'IDEMPOTENCY_KEY_REUSED':
      return 'This upload key was already used with a different file. Try again.';
    case 'IDEMPOTENCY_REQUEST_IN_PROGRESS':
      return 'The previous upload attempt is still in progress. Retrying shortly.';
    default:
      return problem.detail || 'Something went wrong. Try again.';
  }
}
