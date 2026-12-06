import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db/client';
import type { StorageDriver } from '../storage/types';
import type { QueueBundle } from '../queues/queues';
import type { Redis } from 'ioredis';

export interface InfraOptions {
  db: Db;
  redis: Redis;
  storage: StorageDriver;
  queues: QueueBundle;
  closeDb: () => Promise<void>;
  closeRedis: () => Promise<void>;
}

export const infraPlugin = fp(async (app: FastifyInstance, options: InfraOptions) => {
  app.decorate('db', options.db);
  app.decorate('storage', options.storage);
  app.decorate('redis', options.redis);
  app.decorate('queues', options.queues);

  app.addHook('onClose', async () => {
    await options.queues.close().catch(() => undefined);
    await options.closeRedis().catch(() => undefined);
    await options.closeDb().catch(() => undefined);
  });
});
