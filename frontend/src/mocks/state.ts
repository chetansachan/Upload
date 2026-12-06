import type {
  AuthTokens,
  DeadLetter,
  FileDetail,
  FileSummary,
  Page,
  Role,
  Usage,
  WebhookDelivery,
  WebhookEndpoint,
} from '../lib/api/types';
import { makeArtifacts, makeFile, makeJobs, mockId } from './fixtures';

export interface MockUser {
  id: string;
  email: string;
  password: string;
  role: Role;
  quotaBytes: number;
}

export interface MockEndpoint extends WebhookEndpoint {
  ownerId: string;
  secret: string;
}

export interface MockDelivery extends WebhookDelivery {
  endpointId: string;
}

export interface MockDeadLetter extends DeadLetter {
  ownerId: string;
}

export interface MockDb {
  users: Map<string, MockUser>;
  files: Map<string, FileDetail>;
  owners: Map<string, string>;
  endpoints: Map<string, MockEndpoint>;
  deliveries: MockDelivery[];
  deadLetters: MockDeadLetter[];
  idempotency: Map<string, { fileId: string; ownerId: string; name: string }>;
}

const DEFAULT_QUOTA = 1_073_741_824;
const USERS_STORAGE_KEY = 'fileflow.mock.users';

function loadPersistedUsers(): MockUser[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(USERS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as MockUser[]) : [];
  } catch {
    return [];
  }
}

export function persistUser(user: MockUser): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const users = loadPersistedUsers().filter((u) => u.id !== user.id && u.email !== user.email);
    users.push(user);
    localStorage.setItem(USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function createDb(): MockDb {
  const db: MockDb = {
    users: new Map(),
    files: new Map(),
    owners: new Map(),
    endpoints: new Map(),
    deliveries: [],
    deadLetters: [],
    idempotency: new Map(),
  };
  db.users.set('user-1', {
    id: 'user-1',
    email: 'user@example.com',
    password: 'password123',
    role: 'user',
    quotaBytes: DEFAULT_QUOTA,
  });
  db.users.set('admin-1', {
    id: 'admin-1',
    email: 'admin@example.com',
    password: 'password123',
    role: 'admin',
    quotaBytes: DEFAULT_QUOTA,
  });

  // Restore any user accounts created through registration
  const persistedUsers = loadPersistedUsers();
  for (const user of persistedUsers) {
    db.users.set(user.id, user);
  }

  return db;
}

let db: MockDb = createDb();
let simulator = {
  stepMs: 60,
  failTask: undefined as string | undefined,
  failCode: undefined as string | undefined,
};
const timers = new Map<string, Array<ReturnType<typeof setTimeout>>>();

export function getDb(): MockDb {
  return db;
}

export function setSimulatorConfig(
  next: Partial<{ stepMs: number; failTask: string | undefined; failCode: string | undefined }>,
): void {
  simulator = { ...simulator, ...next };
}

export function clearSimulations(): void {
  for (const list of timers.values()) for (const timer of list) clearTimeout(timer);
  timers.clear();
}

export function resetMockState(options: { seedFiles?: boolean; preserveUsers?: boolean } = {}): void {
  clearSimulations();
  const existingUsers = db ? [...db.users.values()] : [];
  db = createDb();
  for (const user of existingUsers) {
    db.users.set(user.id, user);
  }
  simulator = { stepMs: 60, failTask: undefined, failCode: undefined };
  if (options.seedFiles) seedDemoFiles();
}

function base64Url(input: string): string {
  return btoa(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  return atob(normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '='));
}

function mockJwt(user: MockUser, typ: 'access' | 'refresh'): string {
  const header = base64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      sub: user.id,
      role: user.role,
      email: user.email,
      typ,
      exp: Math.floor(Date.now() / 1000) + (typ === 'access' ? 3600 : 86_400),
    }),
  );
  return `${header}.${payload}.mock`;
}

export function createTokens(user: MockUser): AuthTokens {
  return {
    accessToken: mockJwt(user, 'access'),
    refreshToken: mockJwt(user, 'refresh'),
    tokenType: 'Bearer',
    expiresIn: '1h',
  };
}

export function decodeMockToken(token: string): { sub: string; role: Role; email?: string; typ: string } | null {
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const payload = JSON.parse(fromBase64Url(parts[1])) as {
      sub?: string;
      role?: Role;
      email?: string;
      typ?: string;
    };
    if (!payload.sub || !payload.role) return null;
    return { sub: payload.sub, role: payload.role, email: payload.email, typ: payload.typ ?? 'access' };
  } catch {
    return null;
  }
}

export function userFromRequest(request: Request): MockUser | null {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const payload = decodeMockToken(header.slice('Bearer '.length));
  if (!payload || payload.typ !== 'access') return null;
  return db.users.get(payload.sub) ?? null;
}

export function findUserByEmail(email: string): MockUser | undefined {
  const normalized = email.trim().toLowerCase();
  return [...db.users.values()].find((user) => user.email === normalized);
}

export function usageFor(user: MockUser): Usage {
  const used = [...db.files.values()]
    .filter((file) => db.owners.get(file.id) === user.id && file.status !== 'deleted')
    .reduce((sum, file) => sum + file.sizeBytes, 0);
  return {
    quotaBytes: user.quotaBytes,
    usedBytes: used,
    reservedBytes: 0,
    remainingBytes: Math.max(0, user.quotaBytes - used),
    actualBytes: used,
  };
}

export function summarize(file: FileDetail): FileSummary {
  const { jobs: _jobs, artifacts: _artifacts, ...summary } = file;
  return {
    ...summary,
    thumbnailUrl: `/mock/assets/${file.id}/thumbnail:w320`,
    thumbnailExpiresAt: new Date(Date.now() + 300_000).toISOString(),
  };
}

export function listFilesFor(
  user: MockUser,
  options: { limit?: number; cursor?: string | null; status?: string | null },
): Page<FileSummary> {
  const statuses = options.status?.split(',').map((value) => value.trim()).filter(Boolean);
  let files = [...db.files.values()]
    .filter((file) => db.owners.get(file.id) === user.id && file.status !== 'deleted')
    .filter((file) => (statuses && statuses.length > 0 ? statuses.includes(file.status) : true))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

  if (options.cursor) {
    const index = files.findIndex((file) => file.id === options.cursor);
    if (index >= 0) files = files.slice(index + 1);
  }

  const limit = Math.min(Math.max(options.limit ?? 24, 1), 100);
  const page = files.slice(0, limit);
  return {
    items: page.map(summarize),
    nextCursor: files.length > page.length ? (page[page.length - 1]?.id ?? null) : null,
  };
}

export function createFileRecord(
  ownerId: string,
  input: { name: string; mime: string; size: number; callbackUrl?: string },
): FileDetail {
  const kind = input.mime === 'application/pdf' ? 'pdf' : 'image';
  const id = mockId();
  const createdAt = new Date().toISOString();
  const file: FileDetail = {
    id,
    status: 'pending',
    partial: false,
    originalName: input.name,
    declaredMime: input.mime,
    detectedMime: input.mime,
    sizeBytes: input.size,
    checksumSha256: `mock-${id.replaceAll('-', '').slice(0, 16)}`,
    scanStatus: 'pending',
    metadata: {},
    createdAt,
    processedAt: null,
    thumbnailUrl: `/mock/assets/${id}/thumbnail:w320`,
    thumbnailExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    jobs: makeJobs(kind),
    artifacts: [],
  };
  void input.callbackUrl;
  db.files.set(id, file);
  db.owners.set(id, ownerId);
  return file;
}

export function createFileForUpload(
  ownerId: string,
  input: { name: string; mime: string; size: number; callbackUrl?: string },
): FileDetail {
  const file = createFileRecord(ownerId, input);
  simulateFile(file.id);
  return file;
}

export function simulateFile(
  fileId: string,
  options: { failTask?: string; failCode?: string } = {},
): void {
  clearSimulation(fileId);
  const file = db.files.get(fileId);
  if (!file) return;
  const list: Array<ReturnType<typeof setTimeout>> = [];
  const stepMs = Math.max(5, simulator.stepMs);
  const failTask = options.failTask ?? simulator.failTask;
  const failCode = options.failCode ?? simulator.failCode;
  let cursor = 0;

  for (const job of file.jobs) {
    if (job.status === 'done' || job.status === 'failed') continue;
    const startAt = cursor + stepMs;
    const endAt = startAt + stepMs;
    cursor = endAt;

    list.push(
      setTimeout(() => {
        const current = db.files.get(fileId);
        if (!current || current.status === 'deleted') return;
        job.status = 'processing';
        job.attempts += 1;
        job.startedAt = new Date().toISOString();
        current.status = 'processing';
      }, startAt),
    );

    list.push(
      setTimeout(() => {
        const current = db.files.get(fileId);
        if (!current || current.status === 'deleted') return;

        if (failTask === job.task) {
          job.status = 'failed';
          job.finishedAt = new Date().toISOString();
          job.errorCode =
            failCode ?? (current.detectedMime === 'application/pdf' ? 'PDF_CORRUPT' : 'IMAGE_DECODE_FAILED');
          job.errorMessage = 'Simulated processing failure.';
          current.status = 'failed';
          current.partial = true;
          current.processedAt = new Date().toISOString();
          current.artifacts = makeArtifacts(
            current.id,
            current.detectedMime === 'application/pdf' ? 'pdf' : 'image',
            current.sizeBytes,
          ).filter((artifact) => artifact.kind !== 'compressed');
          addDeadLetter(current, job);
          deliverCompletion(current, 'file.failed');
          return;
        }

        job.status = 'done';
        job.finishedAt = new Date().toISOString();
        const remaining = current.jobs.some(
          (candidate) => !['done', 'failed', 'cancelled'].includes(candidate.status),
        );
        if (remaining) return;

        const failed = current.jobs.some((candidate) => candidate.status === 'failed');
        current.status = failed ? 'failed' : 'done';
        current.partial = failed;
        current.processedAt = new Date().toISOString();
        current.artifacts = makeArtifacts(
          current.id,
          current.detectedMime === 'application/pdf' ? 'pdf' : 'image',
          current.sizeBytes,
        );
        deliverCompletion(current, failed ? 'file.failed' : 'file.processed');
      }, endAt),
    );
  }

  timers.set(fileId, list);
}

export function clearSimulation(fileId: string): void {
  const list = timers.get(fileId);
  if (!list) return;
  for (const timer of list) clearTimeout(timer);
  timers.delete(fileId);
}

export function addDeadLetter(file: FileDetail, job: FileDetail['jobs'][number]): void {
  db.deadLetters.unshift({
    id: mockId(),
    jobId: job.id,
    fileId: file.id,
    task: job.task,
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    createdAt: new Date().toISOString(),
    ownerId: db.owners.get(file.id) ?? 'user-1',
  });
}

export function deliverCompletion(file: FileDetail, type: 'file.processed' | 'file.failed'): void {
  const ownerId = db.owners.get(file.id);
  for (const endpoint of db.endpoints.values()) {
    if (endpoint.ownerId !== ownerId || !endpoint.isActive) continue;
    if (!endpoint.events.includes(type)) continue;
    db.deliveries.unshift({
      id: mockId(),
      endpointId: endpoint.id,
      eventId: mockId(),
      attempt: 1,
      status: 'success',
      statusCode: 200,
      durationMs: 120,
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      responseBody: 'ok',
    });
  }
}

function seedDemoFiles(): void {
  const owner = 'user-1';
  const now = Date.now();
  const day = 86_400_000;

  const image = makeFile({
    name: 'product-shot.png',
    mime: 'image/png',
    size: 842_000,
    status: 'done',
    createdAt: new Date(now - day).toISOString(),
  });
  const pdf = makeFile({
    name: 'quarterly-report.pdf',
    mime: 'application/pdf',
    size: 2_480_000,
    status: 'done',
    createdAt: new Date(now - day * 2).toISOString(),
  });
  const failed = makeFile({
    name: 'damaged-photo.jpg',
    mime: 'image/jpeg',
    size: 620_000,
    status: 'failed',
    createdAt: new Date(now - day * 3).toISOString(),
  });
  const pending = makeFile({
    name: 'paperwork.pdf',
    mime: 'application/pdf',
    size: 1_200_000,
    status: 'pending',
    createdAt: new Date(now - 60_000).toISOString(),
    processedAt: null,
    scanStatus: 'pending',
  });
  pending.artifacts = [];

  for (const file of [image, pdf, failed, pending]) {
    db.files.set(file.id, file);
    db.owners.set(file.id, owner);
  }

  simulateFile(pending.id);
}

export function currentOwnerId(fileId: string): string | undefined {
  return db.owners.get(fileId);
}
