import Fastify, { type FastifyServerOptions } from 'fastify';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import multipart from '@fastify/multipart';
import type { AppConfig } from './config/env';
import type { AppInstance } from './types/app';
import { createDb } from './db/client';
import { createStorageDriver } from './storage';
import { createQueues } from './queues/queues';
import { createRedis } from './queues/connection';
import { createMetrics } from './plugins/metrics';
import { requestContextPlugin } from './plugins/request-context';
import { errorsPlugin } from './plugins/errors';
import { securityPlugin } from './plugins/security';
import { authPlugin } from './plugins/auth';
import { infraPlugin } from './plugins/infra';
import { filesRoutes } from './modules/files/routes';
import { downloadsRoutes } from './modules/downloads/routes';
import { webhookRoutes } from './modules/webhooks/routes';
import { authRoutes } from './modules/auth/routes';
import { adminRoutes } from './modules/admin/routes';
import { healthRoutes } from './modules/health/routes';

export interface BuildAppOptions {
  config: AppConfig;
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(options: BuildAppOptions): Promise<AppInstance> {
  const config = options.config;

  const logger: FastifyServerOptions['logger'] =
    options.logger ??
    (config.NODE_ENV === 'test'
      ? false
      : {
          level: config.LOG_LEVEL,
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
              '*.password',
              '*.secret',
              '*.refreshToken',
            ],
            censor: '[redacted]',
          },
        });

  const app = Fastify({
    logger,
    // Node's default five-minute request timeout would cap large uploads.
    // Slow clients are stopped by the upload idle timeout instead.
    requestTimeout: 0,
    bodyLimit: 1024 * 1024,
    trustProxy: true,
    // Signed download tokens live in the path and are longer than the
    // 100-character default.
    routerOptions: { maxParamLength: 4096 },
  }).withTypeProvider<TypeBoxTypeProvider>();

  app.decorate('config', config);

  const { db } = createDb(config);
  const redis = createRedis(config.REDIS_URL);
  const storage = createStorageDriver(config);
  const queues = createQueues(redis);
  const metrics = createMetrics(config);
  app.decorate('metrics', metrics);

  await app.register(infraPlugin, {
    db,
    redis,
    storage,
    queues,
    closeDb: async () => {
      await db.destroy();
    },
    closeRedis: async () => {
      await redis.quit().catch(() => undefined);
    },
  });

  await app.register(multipart, {
    limits: {
      fileSize: config.MAX_FILE_BYTES,
      files: 1,
      fields: 10,
      parts: 12,
      headerPairs: 2000,
    },
  });

  await app.register(requestContextPlugin);
  await app.register(errorsPlugin);
  await app.register(securityPlugin);
  // Swagger pulls in @fastify/static (CJS) and its ESM-only dependencies, which
  // crash on the Vercel runtime. Docs are local/Docker-only; the deployed API
  // exposes the same surface with the UI off.
  if (!process.env.VERCEL) {
    const { swaggerPlugin } = await import('./plugins/swagger.js');
    await app.register(swaggerPlugin);
  }
  await app.register(authPlugin);

  await app.register(authRoutes, { prefix: '/v1' });
  await app.register(filesRoutes, { prefix: '/v1' });
  await app.register(downloadsRoutes, { prefix: '/v1' });
  await app.register(webhookRoutes, { prefix: '/v1' });
  await app.register(adminRoutes, { prefix: '/v1' });
  await app.register(healthRoutes);

  return app;
}
