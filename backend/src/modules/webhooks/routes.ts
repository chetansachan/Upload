import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox';
import { Type } from '@sinclair/typebox';
import { encryptSecret, generateSecret } from '../../shared/crypto';
import { Errors } from '../../shared/errors';
import { newId } from '../../shared/ids';
import { enqueueDelivery } from '../../queues/producers';
import { assertSafeWebhookUrl } from './ssrf-guard';

const EndpointParams = Type.Object({ id: Type.String({ format: 'uuid' }) });
const DeliveryParams = Type.Object({
  id: Type.String({ format: 'uuid' }),
  deliveryId: Type.String({ format: 'uuid' }),
});

const CreateBody = Type.Object(
  {
    url: Type.String({ minLength: 8, maxLength: 2048 }),
    events: Type.Optional(
      Type.Array(Type.Union([Type.Literal('file.processed'), Type.Literal('file.failed')]), {
        minItems: 1,
        maxItems: 2,
      }),
    ),
  },
  { additionalProperties: false },
);

export const webhookRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.post(
    '/webhooks',
    {
      schema: { tags: ['webhooks'], summary: 'Register a webhook endpoint', body: CreateBody },
    },
    async (request, reply) => {
      const safe = await assertSafeWebhookUrl(request.body.url, {
        allowPrivate: app.config.WEBHOOK_ALLOW_PRIVATE,
        allowHttp: app.config.WEBHOOK_ALLOW_HTTP,
      });
      const secret = generateSecret(32);
      const endpoint = await app.db
        .insertInto('webhook_endpoints')
        .values({
          id: newId(),
          owner_id: request.user.sub,
          url: safe.url.toString(),
          secret_enc: encryptSecret(secret, app.config.encryptionKey),
          events: request.body.events ?? ['file.processed', 'file.failed'],
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      reply.code(201);
      return {
        id: endpoint.id,
        url: endpoint.url,
        events: endpoint.events,
        secret,
        createdAt: endpoint.created_at.toISOString(),
      };
    },
  );

  app.get('/webhooks', { schema: { tags: ['webhooks'], summary: 'List webhook endpoints' } }, async (request) => {
    const endpoints = await app.db
      .selectFrom('webhook_endpoints')
      .selectAll()
      .where('owner_id', '=', request.user.sub)
      .orderBy('created_at', 'desc')
      .execute();
    return {
      items: endpoints.map((endpoint) => ({
        id: endpoint.id,
        url: endpoint.url,
        events: endpoint.events,
        isActive: endpoint.is_active,
        consecutiveFailures: endpoint.consecutive_failures,
        createdAt: endpoint.created_at.toISOString(),
      })),
    };
  });

  app.delete(
    '/webhooks/:id',
    { schema: { tags: ['webhooks'], summary: 'Delete a webhook endpoint', params: EndpointParams } },
    async (request, reply) => {
      const result = await app.db
        .deleteFrom('webhook_endpoints')
        .where('id', '=', request.params.id)
        .where('owner_id', '=', request.user.sub)
        .executeTakeFirst();
      if (!result.numDeletedRows) throw Errors.notFound('WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');
      reply.code(204);
      return null;
    },
  );

  app.get(
    '/webhooks/:id/deliveries',
    { schema: { tags: ['webhooks'], summary: 'List recent webhook deliveries', params: EndpointParams } },
    async (request) => {
      const endpoint = await app.db
        .selectFrom('webhook_endpoints')
        .select('id')
        .where('id', '=', request.params.id)
        .where('owner_id', '=', request.user.sub)
        .executeTakeFirst();
      if (!endpoint) throw Errors.notFound('WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');

      const deliveries = await app.db
        .selectFrom('webhook_deliveries')
        .selectAll()
        .where('endpoint_id', '=', endpoint.id)
        .orderBy('created_at', 'desc')
        .limit(50)
        .execute();

      return {
        items: deliveries.map((delivery) => ({
          id: delivery.id,
          eventId: delivery.event_id,
          attempt: delivery.attempt,
          status: delivery.status,
          statusCode: delivery.status_code,
          durationMs: delivery.duration_ms,
          error: delivery.error,
          createdAt: delivery.created_at.toISOString(),
          updatedAt: delivery.updated_at.toISOString(),
        })),
      };
    },
  );

  app.post(
    '/webhooks/:id/deliveries/:deliveryId/redeliver',
    {
      schema: {
        tags: ['webhooks'],
        summary: 'Re-deliver a webhook',
        params: DeliveryParams,
      },
    },
    async (request, reply) => {
      const endpoint = await app.db
        .selectFrom('webhook_endpoints')
        .select('id')
        .where('id', '=', request.params.id)
        .where('owner_id', '=', request.user.sub)
        .executeTakeFirst();
      if (!endpoint) throw Errors.notFound('WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');

      const delivery = await app.db
        .selectFrom('webhook_deliveries')
        .selectAll()
        .where('id', '=', request.params.deliveryId)
        .where('endpoint_id', '=', endpoint.id)
        .executeTakeFirst();
      if (!delivery) throw Errors.notFound('DELIVERY_NOT_FOUND', 'Delivery not found');

      const attempt = delivery.attempt + 1;
      await app.db
        .updateTable('webhook_deliveries')
        .set({ status: 'pending', attempt, error: null, updated_at: new Date() })
        .where('id', '=', delivery.id)
        .execute();

      await enqueueDelivery(app.queues, delivery.id, delivery.event_id, attempt, {
        attempts: app.config.WEBHOOK_MAX_ATTEMPTS,
        baseDelayMs: app.config.WEBHOOK_RETRY_BASE_MS,
      });

      reply.code(202);
      return { id: delivery.id, status: 'pending' as const, attempt };
    },
  );

  app.post(
    '/webhooks/:id/test',
    { schema: { tags: ['webhooks'], summary: 'Send a test event', params: EndpointParams } },
    async (request, reply) => {
      const endpoint = await app.db
        .selectFrom('webhook_endpoints')
        .selectAll()
        .where('id', '=', request.params.id)
        .where('owner_id', '=', request.user.sub)
        .executeTakeFirst();
      if (!endpoint) throw Errors.notFound('WEBHOOK_NOT_FOUND', 'Webhook endpoint not found');
      if (!endpoint.is_active) throw Errors.conflict('WEBHOOK_INACTIVE', 'Webhook endpoint is inactive');

      const eventId = newId();
      await app.db
        .insertInto('webhook_events')
        .values({
          id: eventId,
          type: 'webhook.test',
          file_id: null,
          owner_id: request.user.sub,
          payload: {
            id: eventId,
            type: 'webhook.test',
            createdAt: new Date().toISOString(),
            data: { message: 'This is a test event from file-service' },
          },
        })
        .execute();

      const delivery = await app.db
        .insertInto('webhook_deliveries')
        .values({
          id: newId(),
          event_id: eventId,
          endpoint_id: endpoint.id,
          callback_url: null,
          attempt: 1,
          status: 'pending',
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      await enqueueDelivery(app.queues, delivery.id, eventId, 1, {
        attempts: app.config.WEBHOOK_MAX_ATTEMPTS,
        baseDelayMs: app.config.WEBHOOK_RETRY_BASE_MS,
      });

      reply.code(202);
      return { eventId, deliveryId: delivery.id, status: 'pending' as const };
    },
  );
};
