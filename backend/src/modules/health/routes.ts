import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';

export const healthRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.get('/health/live', { config: { public: true }, schema: { tags: ['health'] } }, async () => ({
    status: 'ok',
  }));

  app.get(
    '/health/ready',
    { config: { public: true }, schema: { tags: ['health'] } },
    async (_request, reply) => {
      const checks = { database: false, redis: false, storage: false };

      try {
        await app.db.selectFrom('users').select('id').limit(1).execute();
        checks.database = true;
      } catch {
        checks.database = false;
      }

      try {
        checks.redis = (await app.redis.ping()) === 'PONG';
      } catch {
        checks.redis = false;
      }

      try {
        checks.storage = await app.storage.ready();
      } catch {
        checks.storage = false;
      }

      const ready = checks.database && checks.redis && checks.storage;
      reply.code(ready ? 200 : 503);
      return { status: ready ? 'ok' : 'degraded', checks };
    },
  );

  app.get('/metrics', { config: { public: true }, schema: { tags: ['health'] } }, async (_request, reply) => {
    reply.type(app.metrics.registry.contentType);
    return app.metrics.registry.metrics();
  });
};
