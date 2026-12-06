import envSchema from 'env-schema';
import { Type, type Static } from '@sinclair/typebox';
import { deriveEncryptionKey, parseSigningKeys, type SigningKeyring } from '../shared/crypto';

const EnvSchema = Type.Object({
  NODE_ENV: Type.Union(
    [Type.Literal('development'), Type.Literal('test'), Type.Literal('production')],
    { default: 'development' },
  ),
  PORT: Type.Integer({ default: 3000, minimum: 1, maximum: 65535 }),
  HOST: Type.String({ default: '0.0.0.0' }),
  LOG_LEVEL: Type.String({ default: 'info' }),
  PUBLIC_BASE_URL: Type.String({ default: 'http://localhost:3000' }),

  DATABASE_URL: Type.String({ default: 'postgres://postgres:postgres@localhost:5432/files' }),
  DATABASE_POOL_MAX: Type.Integer({ default: 10, minimum: 1 }),

  REDIS_URL: Type.String({ default: 'redis://localhost:6379' }),

  JWT_SECRET: Type.String({ default: 'dev-jwt-secret-change-me' }),
  JWT_ACCESS_TTL: Type.String({ default: '1h' }),
  JWT_REFRESH_TTL: Type.String({ default: '7d' }),
  SECRET_ENCRYPTION_KEY: Type.String({ default: '' }),
  URL_SIGNING_KEYS: Type.String({ default: 'dev-1:dev-url-signing-secret' }),

  STORAGE_DRIVER: Type.Union([Type.Literal('local'), Type.Literal('s3'), Type.Literal('blob')], {
    default: 'local',
  }),
  STORAGE_LOCAL_DIR: Type.String({ default: './.data/storage' }),
  S3_ENDPOINT: Type.String({ default: '' }),
  S3_PUBLIC_ENDPOINT: Type.String({ default: '' }),
  S3_BUCKET: Type.String({ default: 'files' }),
  S3_REGION: Type.String({ default: 'us-east-1' }),
  S3_ACCESS_KEY_ID: Type.String({ default: '' }),
  S3_SECRET_ACCESS_KEY: Type.String({ default: '' }),
  S3_FORCE_PATH_STYLE: Type.Boolean({ default: true }),

  MAX_FILE_BYTES: Type.Integer({ default: 52_428_800, minimum: 1 }),
  DEFAULT_QUOTA_BYTES: Type.Integer({ default: 1_073_741_824, minimum: 0 }),
  MAX_URL_TTL_SECONDS: Type.Integer({ default: 3600, minimum: 1 }),
  DEFAULT_URL_TTL_SECONDS: Type.Integer({ default: 300, minimum: 1 }),
  UPLOAD_IDLE_TIMEOUT_MS: Type.Integer({ default: 30_000, minimum: 0 }),
  RATE_LIMIT_MAX: Type.Integer({ default: 300 }),
  RATE_LIMIT_WINDOW: Type.String({ default: '1 minute' }),
  CORS_ORIGIN: Type.String({ default: '' }),

  SCANNER: Type.Union([Type.Literal('noop'), Type.Literal('clamav')], { default: 'noop' }),
  CLAMAV_HOST: Type.String({ default: '127.0.0.1' }),
  CLAMAV_PORT: Type.Integer({ default: 3310 }),
  CLAMAV_TIMEOUT_MS: Type.Integer({ default: 30_000 }),

  PDF_TIMEOUT_MS: Type.Integer({ default: 20_000 }),
  PDF_MAX_PAGES: Type.Integer({ default: 200 }),
  PDF_MAX_TEXT_BYTES: Type.Integer({ default: 1_048_576 }),

  CONCURRENCY_IMAGE: Type.Integer({ default: 2, minimum: 1 }),
  CONCURRENCY_PDF: Type.Integer({ default: 2, minimum: 1 }),
  CONCURRENCY_SCAN: Type.Integer({ default: 2, minimum: 1 }),
  CONCURRENCY_WEBHOOK: Type.Integer({ default: 4, minimum: 1 }),

  WEBHOOK_ALLOW_PRIVATE: Type.Boolean({ default: false }),
  WEBHOOK_ALLOW_HTTP: Type.Boolean({ default: false }),
  WEBHOOK_MAX_ATTEMPTS: Type.Integer({ default: 8, minimum: 1 }),
  WEBHOOK_RETRY_BASE_MS: Type.Integer({ default: 5000, minimum: 100 }),
  WEBHOOK_TIMEOUT_MS: Type.Integer({ default: 5000, minimum: 100 }),

  SWEEP_INTERVAL_MS: Type.Integer({ default: 60_000, minimum: 1000 }),
  SWEEP_PENDING_GRACE_MS: Type.Integer({ default: 30_000, minimum: 0 }),
  JOB_STALE_MS: Type.Integer({ default: 120_000, minimum: 1000 }),
  RETENTION_DAYS: Type.Integer({ default: 30, minimum: 0 }),
});

export type Env = Static<typeof EnvSchema>;

export interface AppConfig extends Env {
  signingKeys: SigningKeyring;
  encryptionKey: Buffer;
}

export function loadConfig(data: NodeJS.ProcessEnv = process.env): AppConfig {
  const env = envSchema<Env>({ schema: EnvSchema, data, dotenv: true });
  const signingKeys = parseSigningKeys(env.URL_SIGNING_KEYS);
  const encryptionKey = env.SECRET_ENCRYPTION_KEY
    ? deriveEncryptionKey(env.SECRET_ENCRYPTION_KEY)
    : deriveEncryptionKey(env.JWT_SECRET);
  return { ...env, signingKeys, encryptionKey };
}

export function isProduction(config: AppConfig): boolean {
  return config.NODE_ENV === 'production';
}
