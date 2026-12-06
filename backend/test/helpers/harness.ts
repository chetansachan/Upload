import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import pino from 'pino';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { buildApp } from '../../src/app';
import { loadConfig, type AppConfig } from '../../src/config/env';
import { runMigrations } from '../../src/db/migrate';
import { startWorkers, type WorkerBundle } from '../../src/queues/processors';
import type { AppInstance } from '../../src/types/app';
import { multipartBody, streamingMultipart } from './multipart';
import { waitFor } from './wait';

export interface HarnessOptions {
  env?: Record<string, string>;
  startWorkers?: boolean;
}

export interface RegisteredUser {
  id: string;
  email: string;
  password: string;
  token: string;
}

export interface FileDetail {
  id: string;
  status: string;
  partial: boolean;
  originalName: string;
  detectedMime: string;
  sizeBytes: number;
  checksumSha256: string;
  scanStatus: string;
  jobs: Array<{ task: string; status: string; attempts: number; errorCode: string | null }>;
  artifacts: Array<{ kind: string; variant: string; mime: string; sizeBytes: number; width: number | null; height: number | null }>;
}

export interface UploadOptions {
  filename?: string;
  contentType?: string;
  query?: string;
  idempotencyKey?: string;
  streamed?: boolean;
}

export interface Harness {
  app: AppInstance;
  config: AppConfig;
  startWorkers: () => WorkerBundle;
  registerUser: (email?: string, password?: string, quotaBytes?: number) => Promise<RegisteredUser>;
  upload: (
    token: string,
    file: Buffer,
    options?: UploadOptions,
  ) => Promise<{ statusCode: number; headers: Record<string, unknown>; body: any }>;
  getFile: (token: string, fileId: string) => Promise<{ statusCode: number; body: any }>;
  waitForFile: (token: string, fileId: string, predicate: (file: FileDetail) => boolean) => Promise<FileDetail>;
  close: () => Promise<void>;
}

export async function createHarness(options: HarnessOptions = {}): Promise<Harness> {
  const postgres: StartedTestContainer = await new GenericContainer('postgres:16-alpine')
    .withEnvironment({ POSTGRES_USER: 'postgres', POSTGRES_PASSWORD: 'postgres', POSTGRES_DB: 'files' })
    .withExposedPorts(5432)
    .withWaitStrategy(Wait.forLogMessage(/database system is ready to accept connections/, 2))
    .withStartupTimeout(180_000)
    .start();

  const redis: StartedTestContainer = await new GenericContainer('redis:7-alpine')
    .withExposedPorts(6379)
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/, 1))
    .withStartupTimeout(120_000)
    .start();

  const databaseUrl = `postgres://postgres:postgres@${postgres.getHost()}:${postgres.getMappedPort(5432)}/files`;
  const redisUrl = `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`;
  await runMigrations(databaseUrl, resolve('migrations'));

  const storageDir = await mkdtemp(join(tmpdir(), 'file-service-test-'));

  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: storageDir,
    PUBLIC_BASE_URL: 'http://localhost:3000',
    MAX_FILE_BYTES: '5242880',
    DEFAULT_QUOTA_BYTES: '10485760',
    MAX_URL_TTL_SECONDS: '3600',
    DEFAULT_URL_TTL_SECONDS: '300',
    UPLOAD_IDLE_TIMEOUT_MS: '5000',
    RATE_LIMIT_MAX: '100000',
    WEBHOOK_ALLOW_PRIVATE: 'true',
    WEBHOOK_ALLOW_HTTP: 'true',
    WEBHOOK_MAX_ATTEMPTS: '4',
    WEBHOOK_RETRY_BASE_MS: '200',
    WEBHOOK_TIMEOUT_MS: '2000',
    SWEEP_INTERVAL_MS: '600000',
    SWEEP_PENDING_GRACE_MS: '0',
    JOB_STALE_MS: '1000',
    LOG_LEVEL: 'silent',
    ...(options.env ?? {}),
  } as NodeJS.ProcessEnv);

  const app = await buildApp({ config, logger: false });
  await app.ready();

  let workerBundle: WorkerBundle | null = null;
  const startWorkersNow = () => {
    workerBundle = startWorkers({
      db: app.db,
      storage: app.storage,
      config,
      queues: app.queues,
      logger: pino({ level: 'silent' }),
    });
    return workerBundle;
  };

  if (options.startWorkers !== false) startWorkersNow();

  const registerUser = async (email?: string, password = 'password123', quotaBytes?: number) => {
    const address = email ?? `user-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
    const response = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { email: address, password },
    });
    if (response.statusCode !== 201) {
      throw new Error(`Registration failed: ${response.statusCode} ${response.body}`);
    }
    const body = response.json() as { accessToken: string };
    const user = await app.db.selectFrom('users').selectAll().where('email', '=', address).executeTakeFirstOrThrow();
    if (quotaBytes !== undefined) {
      await app.db.updateTable('users').set({ quota_bytes: quotaBytes }).where('id', '=', user.id).execute();
    }
    return { id: user.id, email: address, password, token: body.accessToken };
  };

  const upload = async (token: string, file: Buffer, uploadOptions: UploadOptions = {}) => {
    const filename = uploadOptions.filename ?? 'upload.png';
    const contentType = uploadOptions.contentType ?? 'image/png';
    const body = uploadOptions.streamed
      ? streamingMultipart(file, filename, contentType)
      : multipartBody(file, filename, contentType);
    const response = await app.inject({
      method: 'POST',
      url: `/v1/files${uploadOptions.query ?? ''}`,
      headers: {
        ...body.headers,
        authorization: `Bearer ${token}`,
        ...(uploadOptions.idempotencyKey ? { 'idempotency-key': uploadOptions.idempotencyKey } : {}),
      },
      payload: body.payload,
    });
    let parsed: unknown = null;
    try {
      parsed = response.json();
    } catch {
      parsed = response.body;
    }
    return { statusCode: response.statusCode, headers: response.headers, body: parsed };
  };

  const getFile = async (token: string, fileId: string) => {
    const response = await app.inject({
      method: 'GET',
      url: `/v1/files/${fileId}`,
      headers: { authorization: `Bearer ${token}` },
    });
    let parsed: unknown = null;
    try {
      parsed = response.json();
    } catch {
      parsed = response.body;
    }
    return { statusCode: response.statusCode, body: parsed };
  };

  const waitForFile = (token: string, fileId: string, predicate: (file: FileDetail) => boolean) =>
    waitFor(
      async () => {
        const result = await getFile(token, fileId);
        return result.body as FileDetail;
      },
      predicate,
      { timeoutMs: 30_000, intervalMs: 100, description: `file ${fileId} to reach expected state` },
    );

  const close = async () => {
    await workerBundle?.close().catch(() => undefined);
    await app.close().catch(() => undefined);
    await rm(storageDir, { recursive: true, force: true }).catch(() => undefined);
    await redis.stop().catch(() => undefined);
    await postgres.stop().catch(() => undefined);
  };

  return { app, config, startWorkers: startWorkersNow, registerUser, upload, getFile, waitForFile, close };
}
