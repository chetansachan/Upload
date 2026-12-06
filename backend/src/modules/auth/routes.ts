import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import type { FastifyInstance } from 'fastify';
import { Type } from '@sinclair/typebox';
import { Errors } from '../../shared/errors';
import type { AppConfig } from '../../config/env';
import type { UserRow } from '../../db/types';
import { quotaSnapshot } from '../quota/service';
import { createUser, findUserById, verifyCredentials } from '../users/service';

const CredentialsBody = Type.Object(
  {
    email: Type.String({ format: 'email', maxLength: 320 }),
    password: Type.String({ minLength: 8, maxLength: 200 }),
  },
  { additionalProperties: false },
);

const RefreshBody = Type.Object({ refreshToken: Type.String({ minLength: 10, maxLength: 4096 }) }, {
  additionalProperties: false,
});

function issueTokens(app: { jwt: FastifyInstance['jwt']; config: AppConfig }, user: UserRow) {
  const accessToken = app.jwt.sign(
    { sub: user.id, role: user.role, typ: 'access', email: user.email },
    { expiresIn: app.config.JWT_ACCESS_TTL },
  );
  const refreshToken = app.jwt.sign(
    { sub: user.id, role: user.role, typ: 'refresh', email: user.email },
    { expiresIn: app.config.JWT_REFRESH_TTL },
  );
  return { accessToken, refreshToken, tokenType: 'Bearer' as const, expiresIn: app.config.JWT_ACCESS_TTL };
}

export const authRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.post(
    '/auth/register',
    {
      config: { public: true, rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: { tags: ['auth'], summary: 'Register a user', body: CredentialsBody },
    },
    async (request, reply) => {
      const user = await createUser(app.db, {
        email: request.body.email,
        password: request.body.password,
        quotaBytes: app.config.DEFAULT_QUOTA_BYTES,
      });
      reply.code(201);
      return issueTokens(app, user);
    },
  );

  app.post(
    '/auth/login',
    {
      config: { public: true, rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: { tags: ['auth'], summary: 'Log in', body: CredentialsBody },
    },
    async (request) => {
      const user = await verifyCredentials(app.db, request.body.email, request.body.password);
      if (!user) throw Errors.unauthorized('Invalid email or password');
      return issueTokens(app, user);
    },
  );

  app.post(
    '/auth/refresh',
    {
      config: { public: true, rateLimit: { max: 60, timeWindow: '1 minute' } },
      schema: { tags: ['auth'], summary: 'Exchange a refresh token', body: RefreshBody },
    },
    async (request) => {
      let payload: { sub: string; typ: string };
      try {
        payload = app.jwt.verify<{ sub: string; typ: string }>(request.body.refreshToken);
      } catch {
        throw Errors.unauthorized('Invalid or expired refresh token');
      }
      if (payload.typ !== 'refresh') throw Errors.unauthorized('Refresh token required');
      const user = await findUserById(app.db, payload.sub);
      if (!user) throw Errors.unauthorized('User no longer exists');
      return issueTokens(app, user);
    },
  );

  app.get(
    '/me/usage',
    { schema: { tags: ['users'], summary: 'Get storage quota usage' } },
    async (request) => {
      const snapshot = await quotaSnapshot(app.db, request.user.sub);
      if (!snapshot) throw Errors.notFound('USER_NOT_FOUND', 'User not found');
      return {
        quotaBytes: snapshot.quotaBytes,
        usedBytes: snapshot.usedBytes,
        reservedBytes: snapshot.reservedBytes,
        remainingBytes: snapshot.remainingBytes,
        actualBytes: snapshot.actualBytes,
      };
    },
  );
};
