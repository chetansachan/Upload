export type Role = 'user' | 'admin';

export type FileStatus = 'pending' | 'processing' | 'done' | 'failed' | 'rejected' | 'deleted';
export type JobStatus = 'pending' | 'processing' | 'done' | 'failed' | 'cancelled';
export type ScanStatus = 'pending' | 'clean' | 'infected' | 'skipped' | 'error';

export type TaskName =
  | 'scan'
  | 'inspect'
  | 'thumbnail'
  | 'compress'
  | 'pdf_info'
  | 'pdf_text'
  | 'pdf_preview';

export interface Job {
  id: string;
  task: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  nextRetryAt: string | null;
}

export interface Artifact {
  kind: string;
  variant: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  checksum: string | null;
}

export interface FileSummary {
  id: string;
  status: FileStatus;
  partial: boolean;
  originalName: string;
  declaredMime: string | null;
  detectedMime: string;
  sizeBytes: number;
  checksumSha256: string;
  scanStatus: ScanStatus;
  metadata: Record<string, unknown>;
  createdAt: string;
  processedAt: string | null;
  thumbnailUrl?: string | null;
  thumbnailExpiresAt?: string | null;
}

export interface FileDetail extends FileSummary {
  jobs: Job[];
  artifacts: Artifact[];
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export interface Usage {
  quotaBytes: number;
  usedBytes: number;
  reservedBytes: number;
  remainingBytes: number;
  actualBytes: number;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
}

export interface TokenPayload {
  sub: string;
  role: Role;
  typ: 'access' | 'refresh';
  email?: string;
  exp?: number;
}

export interface DownloadUrl {
  url: string;
  expiresIn: number;
  expiresAt: string;
  mime: string;
  sizeBytes: number;
  filename: string;
  contentDisposition: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  requestId?: string;
  [key: string]: unknown;
}

export interface WebhookEndpoint {
  id: string;
  url: string;
  events: string[];
  isActive: boolean;
  consecutiveFailures: number;
  createdAt: string;
}

export interface CreatedWebhook extends WebhookEndpoint {
  secret: string;
}

export interface WebhookDelivery {
  id: string;
  eventId: string;
  attempt: number;
  status: 'pending' | 'success' | 'failed';
  statusCode: number | null;
  durationMs: number | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  responseBody?: string | null;
}

export interface QueueStat {
  name: string;
  counts: Record<string, number>;
}

export interface AdminStats {
  files: Array<{ status: string; count: number }>;
  jobs: Array<{ status: string; count: number }>;
  deadLetters: number;
  queues: QueueStat[];
}

export interface DeadLetter {
  id: string;
  jobId: string;
  fileId: string;
  task: string;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface HealthReady {
  status: 'ok' | 'degraded';
  checks: { database: boolean; redis: boolean; storage: boolean };
}

export interface FileFilters {
  q?: string;
  type?: 'all' | 'images' | 'pdfs';
  status?: string;
  sort?: 'newest' | 'oldest' | 'largest' | 'name';
  view?: 'grid' | 'list';
}
