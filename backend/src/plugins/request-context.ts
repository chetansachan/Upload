import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';
import type { RequestContext } from '../types/fastify';

export const requestContextPlugin = fp(async (app: FastifyInstance) => {
  app.decorateRequest('ctx', null as unknown as RequestContext);
  app.addHook('onRequest', async (request) => {
    request.ctx = {
      requestId: request.id,
      userId: null,
      startedAt: Date.now(),
    };
  });
});
