import type { Kysely } from 'kysely';
import type { Redis } from 'ioredis';
import type { AppConfig } from '../config/env';
import type { DB } from '../db/types';
import type { StorageDriver } from '../storage/types';
import type { QueueBundle } from '../queues/queues';
import type { Metrics } from '../plugins/metrics';

export interface RequestContext {
  requestId: string;
  userId: string | null;
  startedAt: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig;
    db: Kysely<DB>;
    storage: StorageDriver;
    redis: Redis;
    queues: QueueBundle;
    metrics: Metrics;
  }

  interface FastifyRequest {
    ctx: RequestContext;
  }

  interface FastifyContextConfig {
    public?: boolean;
    roles?: Array<'user' | 'admin'>;
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; role: 'user' | 'admin'; typ: 'access' | 'refresh'; email?: string };
    user: { sub: string; role: 'user' | 'admin'; typ: 'access' | 'refresh'; email?: string };
  }
}
