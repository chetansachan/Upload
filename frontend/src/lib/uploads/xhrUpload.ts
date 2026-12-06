import { apiUrl } from '../api/base';
import { parseProblem, retryAfterSeconds } from '../api/problem';
import type { ProblemDetails } from '../api/types';

export interface XhrLike {
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null };
  status: number;
  responseText: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  ontimeout: (() => void) | null;
  onabort: (() => void) | null;
  open(method: string, url: string): void;
  setRequestHeader(name: string, value: string): void;
  getResponseHeader(name: string): string | null;
  send(body: FormData): void;
  abort(): void;
}

export type XhrFactory = () => XhrLike;

export interface XhrUploadArgs {
  file: File;
  fields?: Record<string, string>;
  query?: Record<string, string | undefined>;
  idempotencyKey: string;
  accessToken?: string | null;
  signal: AbortSignal;
  onProgress: (loaded: number, total: number) => void;
  xhrFactory?: XhrFactory;
}

export type XhrUploadResult =
  | { ok: true; fileId: string; replayed: boolean }
  | {
      ok: false;
      kind: 'http' | 'network' | 'canceled' | 'timeout';
      status?: number;
      problem?: ProblemDetails;
      retryAfterSeconds?: number;
    };

const defaultFactory: XhrFactory = () => new XMLHttpRequest() as unknown as XhrLike;

export function xhrUpload(args: XhrUploadArgs): Promise<XhrUploadResult> {
  return new Promise((resolve) => {
    if (args.signal.aborted) {
      resolve({ ok: false, kind: 'canceled' });
      return;
    }

    const xhr = (args.xhrFactory ?? defaultFactory)();
    let settled = false;
    const finish = (result: XhrUploadResult) => {
      if (settled) return;
      settled = true;
      args.signal.removeEventListener('abort', onAbort);
      resolve(result);
    };

    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(args.query ?? {})) {
      if (value !== undefined && value !== '') search.set(key, value);
    }
    const url = `${apiUrl('/v1/files')}${search.toString() ? `?${search.toString()}` : ''}`;

    xhr.open('POST', url);
    if (args.accessToken) xhr.setRequestHeader('Authorization', `Bearer ${args.accessToken}`);
    xhr.setRequestHeader('Idempotency-Key', args.idempotencyKey);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) args.onProgress(event.loaded, event.total);
    };

    xhr.onload = () => {
      const text = xhr.responseText ?? '';
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const body = JSON.parse(text) as { id?: string };
          if (body.id) {
            finish({
              ok: true,
              fileId: body.id,
              replayed: xhr.getResponseHeader('Idempotency-Replayed') === 'true',
            });
            return;
          }
        } catch {
          // fall through to a problem
        }
        finish({
          ok: false,
          kind: 'http',
          status: xhr.status,
          problem: parseProblem(xhr.status, text, 'Upload response was not understood'),
        });
        return;
      }
      finish({
        ok: false,
        kind: 'http',
        status: xhr.status,
        problem: parseProblem(xhr.status, text),
        retryAfterSeconds: retryAfterSeconds(xhr.getResponseHeader('Retry-After')),
      });
    };

    xhr.onerror = () => finish({ ok: false, kind: 'network' });
    xhr.ontimeout = () => finish({ ok: false, kind: 'timeout' });
    xhr.onabort = () => finish({ ok: false, kind: 'canceled' });

    const onAbort = () => {
      xhr.abort();
      finish({ ok: false, kind: 'canceled' });
    };
    args.signal.addEventListener('abort', onAbort, { once: true });

    const form = new FormData();
    // Fields must precede the file part: servers expose only fields that arrive
    // before the file. (Fileflow's API also accepts options as query params.)
    for (const [key, value] of Object.entries(args.fields ?? {})) form.append(key, value);
    form.append('file', args.file, args.file.name);
    xhr.send(form);
  });
}
