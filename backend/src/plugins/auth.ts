import fp from 'fastify-plugin';
import jwt from '@fastify/jwt';
import type { FastifyContextConfig, FastifyInstance } from 'fastify';
import { Errors } from '../shared/errors';

const PUBLIC_PREFIXES = ['/health', '/docs', '/metrics', '/v1/auth/', '/v1/d/'];

/**
 * Authentication runs globally. Routes opt out with `config.public = true`;
 * the path allowlist covers plugin-registered routes (docs, health, metrics,
 * auth endpoints and token-based downloads). Role checks come from
 * `config.roles`, so every route is authenticated unless it explicitly isn't.
 */
export const authPlugin = fp(async (app: FastifyInstance) => {
  await app.register(jwt, { secret: app.config.JWT_SECRET });

  app.addHook('onRequest', async (request) => {
    if (request.method === 'OPTIONS') return;

    const path = (request.url.split('?')[0] ?? '/').toLowerCase();
    if (PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix))) return;

    const routeConfig = (request.routeOptions?.config ?? {}) as FastifyContextConfig;
    if (routeConfig.public) return;
    if (!request.routeOptions?.url) return;

    await request.jwtVerify();
    if (request.user.typ !== 'access') throw Errors.unauthorized('Access token required');
    if (routeConfig.roles && !routeConfig.roles.includes(request.user.role)) {
      throw Errors.forbidden('Insufficient role');
    }
    request.ctx.userId = request.user.sub;
  });
});
