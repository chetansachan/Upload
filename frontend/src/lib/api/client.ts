import { apiUrl } from './base';
import { getAccessToken, refreshSession } from './auth';
import { parseProblem } from './problem';
import type {
  AdminStats,
  AuthTokens,
  CreatedWebhook,
  DeadLetter,
  DownloadUrl,
  FileDetail,
  FileSummary,
  HealthReady,
  Page,
  ProblemDetails,
  Usage,
  WebhookDelivery,
  WebhookEndpoint,
} from './types';

export class ApiError extends Error {
  readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail);
    this.name = 'ApiError';
    this.problem = problem;
  }

  get status(): number {
    return this.problem.status;
  }
}

export interface ApiClientOptions {
  fetchImpl?: typeof fetch;
  getToken?: () => string | null;
  refresh?: () => Promise<boolean>;
}

export interface ListFilesParams {
  limit?: number;
  cursor?: string | null;
  status?: string;
}

function jsonInit(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function readFileBytes(file: File): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsArrayBuffer(file);
  });
}

export function createApiClient(options: ApiClientOptions = {}) {
  const fetchImpl: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const getToken = options.getToken ?? getAccessToken;
  const refresh = options.refresh ?? refreshSession;

  async function request<T>(
    path: string,
    init: RequestInit = {},
    requestOptions: { auth?: boolean; retryOn401?: boolean } = {},
  ): Promise<T> {
    const auth = requestOptions.auth ?? true;
    const headers = new Headers(init.headers);
    if (init.body && !(init.body instanceof FormData) && !headers.has('content-type')) {
      headers.set('content-type', 'application/json');
    }
    if (auth) {
      const token = getToken();
      if (token) headers.set('authorization', `Bearer ${token}`);
    }

    const response = await fetchImpl(apiUrl(path), { ...init, headers });

    if (response.status === 401 && auth && (requestOptions.retryOn401 ?? true)) {
      const refreshed = await refresh();
      if (refreshed) return request<T>(path, init, { auth, retryOn401: false });
    }

    if (!response.ok) {
      const text = await response.text();
      throw new ApiError(parseProblem(response.status, text));
    }

    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  return {
    request,
    login(email: string, password: string): Promise<AuthTokens> {
      return request<AuthTokens>('/v1/auth/login', jsonInit({ email, password }), { auth: false });
    },
    register(email: string, password: string): Promise<AuthTokens> {
      return request<AuthTokens>('/v1/auth/register', jsonInit({ email, password }), { auth: false });
    },
    listFiles(params: ListFilesParams = {}): Promise<Page<FileSummary>> {
      const search = new URLSearchParams();
      if (params.limit) search.set('limit', String(params.limit));
      if (params.cursor) search.set('cursor', params.cursor);
      if (params.status) search.set('status', params.status);
      const query = search.toString();
      return request<Page<FileSummary>>(`/v1/files${query ? `?${query}` : ''}`);
    },
    getFile(id: string): Promise<FileDetail> {
      return request<FileDetail>(`/v1/files/${encodeURIComponent(id)}`);
    },
    deleteFile(id: string): Promise<void> {
      return request<void>(`/v1/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    reprocess(id: string): Promise<{ id: string; status: string; enqueued: number }> {
      return request(`/v1/files/${encodeURIComponent(id)}/reprocess`, { method: 'POST' });
    },
    downloadUrl(
      id: string,
      variant = 'original',
      expiresIn?: number,
      disposition?: 'attachment' | 'inline',
    ): Promise<DownloadUrl> {
      const search = new URLSearchParams({ variant });
      if (expiresIn) search.set('expiresIn', String(expiresIn));
      if (disposition) search.set('disposition', disposition);
      return request<DownloadUrl>(`/v1/files/${encodeURIComponent(id)}/download-url?${search.toString()}`);
    },
    usage(): Promise<Usage> {
      return request<Usage>('/v1/me/usage');
    },
    webhooks(): Promise<{ items: WebhookEndpoint[] }> {
      return request('/v1/webhooks');
    },
    createWebhook(input: { url: string; events?: string[] }): Promise<CreatedWebhook> {
      return request('/v1/webhooks', jsonInit(input));
    },
    deleteWebhook(id: string): Promise<void> {
      return request<void>(`/v1/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    webhookDeliveries(id: string): Promise<{ items: WebhookDelivery[] }> {
      return request(`/v1/webhooks/${encodeURIComponent(id)}/deliveries`);
    },
    redeliverWebhook(id: string, deliveryId: string): Promise<{ id: string; status: string; attempt: number }> {
      return request(`/v1/webhooks/${encodeURIComponent(id)}/deliveries/${encodeURIComponent(deliveryId)}/redeliver`, {
        method: 'POST',
      });
    },
    testWebhook(id: string): Promise<{ eventId: string; deliveryId: string; status: string }> {
      return request(`/v1/webhooks/${encodeURIComponent(id)}/test`, { method: 'POST' });
    },
    adminStats(): Promise<AdminStats> {
      return request('/v1/admin/stats');
    },
    deadLetters(): Promise<{ items: DeadLetter[] }> {
      return request('/v1/admin/dead-letters');
    },
    retryJob(id: string): Promise<{ id: string; status: string; task: string }> {
      return request(`/v1/admin/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' });
    },
    health(): Promise<HealthReady> {
      return request<HealthReady>('/health/ready', {}, { auth: false });
    },
    /**
     * Non-streaming upload helper. The console itself uses the XHR transport
     * (for progress); this builds a bounded multipart body for tests and
     * scripted fallbacks, with option fields before the file part.
     */
    async uploadFile(
      file: File,
      options: { idempotencyKey?: string; callbackUrl?: string; tasks?: string } = {},
    ): Promise<{ id: string; status: string; webhookSecret?: string }> {
      const boundary = `----fileflow-${Math.random().toString(16).slice(2)}`;
      const encoder = new TextEncoder();
      const fields: Array<[string, string]> = [];
      if (options.callbackUrl) fields.push(['callbackUrl', options.callbackUrl]);
      if (options.tasks) fields.push(['tasks', options.tasks]);

      let head = '';
      for (const [name, value] of fields) {
        head += `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
      }
      const safeName = file.name.replace(/[\r\n"]/g, '');
      head += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${safeName}"\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;
      const tail = `\r\n--${boundary}--\r\n`;

      const headBytes = encoder.encode(head);
      const fileBytes = await readFileBytes(file);
      const tailBytes = encoder.encode(tail);
      const body = new Uint8Array(headBytes.length + fileBytes.length + tailBytes.length);
      body.set(headBytes, 0);
      body.set(fileBytes, headBytes.length);
      body.set(tailBytes, headBytes.length + fileBytes.length);

      const search = new URLSearchParams();
      if (options.callbackUrl) search.set('callbackUrl', options.callbackUrl);
      if (options.tasks) search.set('tasks', options.tasks);

      return request(
        `/v1/files${search.toString() ? `?${search.toString()}` : ''}`,
        {
          method: 'POST',
          headers: {
            'content-type': `multipart/form-data; boundary=${boundary}`,
            'content-length': String(body.length),
            ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
          },
          body,
        },
      );
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

export const api = createApiClient();
