import { sql } from 'kysely';
import { UnrecoverableError, type Job } from 'bullmq';
import { request } from 'undici';
import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import type { Db } from '../../db/client';
import type { DeliveryRow, EndpointRow, EventRow, FileRow } from '../../db/types';
import { decryptSecret } from '../../shared/crypto';
import { Errors } from '../../shared/errors';
import { newId } from '../../shared/ids';
import type { QueueBundle } from '../../queues/queues';
import { enqueueDelivery } from '../../queues/producers';
import type { Metrics } from '../../plugins/metrics';
import { getFile } from '../files/repo';
import { signWebhookPayload } from './signer';
import { assertSafeWebhookUrl, createWebhookAgent } from './ssrf-guard';
import type { DeliveryJobData } from '../../queues/queues';

export interface WebhookDeps {
  db: Db;
  config: AppConfig;
  queues: QueueBundle;
  logger?: Logger;
  metrics?: Metrics;
}

const agents = new Map<boolean, ReturnType<typeof createWebhookAgent>>();

function agentFor(allowPrivate: boolean) {
  let agent = agents.get(allowPrivate);
  if (!agent) {
    agent = createWebhookAgent({ allowPrivate, allowHttp: true });
    agents.set(allowPrivate, agent);
  }
  return agent;
}

export async function dispatchEvent(deps: WebhookDeps, eventId: string): Promise<{ enqueued: number }> {
  const event = await deps.db
    .selectFrom('webhook_events')
    .selectAll()
    .where('id', '=', eventId)
    .executeTakeFirst();
  if (!event) return { enqueued: 0 };

  const endpoints = await deps.db
    .selectFrom('webhook_endpoints')
    .selectAll()
    .where('owner_id', '=', event.owner_id)
    .where('is_active', '=', true)
    .where(sql<boolean>`${event.type} = ANY(events)`)
    .execute();

  const file = event.file_id ? await getFile(deps.db, event.file_id) : undefined;
  const targets: Array<{ endpointId: string | null; url: string; secretEnc: string }> = endpoints.map((endpoint) => ({
    endpointId: endpoint.id,
    url: endpoint.url,
    secretEnc: endpoint.secret_enc,
  }));

  if (file?.callback_url && file.callback_secret_enc) {
    targets.push({ endpointId: null, url: file.callback_url, secretEnc: file.callback_secret_enc });
  }

  const existing = await deps.db
    .selectFrom('webhook_deliveries')
    .selectAll()
    .where('event_id', '=', event.id)
    .execute();

  let enqueued = 0;
  for (const target of targets) {
    const already = existing.some((delivery) =>
      target.endpointId ? delivery.endpoint_id === target.endpointId : delivery.callback_url === target.url,
    );
    if (already) continue;

    const delivery = await deps.db
      .insertInto('webhook_deliveries')
      .values({
        id: newId(),
        event_id: event.id,
        endpoint_id: target.endpointId,
        callback_url: target.endpointId ? null : target.url,
        attempt: 1,
        status: 'pending',
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await enqueueDelivery(deps.queues, delivery.id, event.id, 1, {
      attempts: deps.config.WEBHOOK_MAX_ATTEMPTS,
      baseDelayMs: deps.config.WEBHOOK_RETRY_BASE_MS,
    });
    enqueued += 1;
  }

  await deps.db
    .updateTable('webhook_events')
    .set({ dispatched_at: new Date() })
    .where('id', '=', event.id)
    .execute();

  return { enqueued };
}

class WebhookHttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly responseBody: string,
  ) {
    super(`Webhook endpoint responded with ${statusCode}`);
    this.name = 'WebhookHttpError';
  }
}

export async function deliverWebhook(deps: WebhookDeps, job: Job<DeliveryJobData>): Promise<void> {
  const delivery = await deps.db
    .selectFrom('webhook_deliveries')
    .selectAll()
    .where('id', '=', job.data.deliveryId)
    .executeTakeFirst();
  if (!delivery) return;
  if (delivery.status !== 'pending') return;

  const event = await deps.db
    .selectFrom('webhook_events')
    .selectAll()
    .where('id', '=', delivery.event_id)
    .executeTakeFirst();
  if (!event) {
    await markDeliveryFailed(deps.db, delivery.id, 1, 'EVENT_MISSING', 'Webhook event no longer exists');
    return;
  }

  const endpoint = delivery.endpoint_id
    ? await deps.db
        .selectFrom('webhook_endpoints')
        .selectAll()
        .where('id', '=', delivery.endpoint_id)
        .executeTakeFirst()
    : undefined;

  if (delivery.endpoint_id && (!endpoint || !endpoint.is_active)) {
    await markDeliveryFailed(deps.db, delivery.id, 1, 'ENDPOINT_INACTIVE', 'Webhook endpoint is not active');
    return;
  }

  const file = event.file_id ? await getFile(deps.db, event.file_id) : undefined;
  const secret = resolveSecret(deps, endpoint, file);
  if (!secret) {
    await markDeliveryFailed(deps.db, delivery.id, 1, 'SECRET_MISSING', 'No signing secret for delivery');
    return;
  }

  const target = endpoint?.url ?? delivery.callback_url;
  if (!target) {
    await markDeliveryFailed(deps.db, delivery.id, 1, 'URL_MISSING', 'No webhook URL for delivery');
    return;
  }

  const attempt = (job.attemptsMade ?? 0) + 1;
  const maxAttempts = job.opts.attempts ?? 1;
  const body = JSON.stringify(event.payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signWebhookPayload(secret, timestamp, body);

  let statusCode: number | null = null;
  let responseBody = '';
  let durationMs = 0;

  try {
    await assertSafeWebhookUrl(target, {
      allowPrivate: deps.config.WEBHOOK_ALLOW_PRIVATE,
      allowHttp: deps.config.WEBHOOK_ALLOW_HTTP,
    });

    const started = Date.now();
    const response = await postJson(target, body, signature, event.id, deps.config);
    durationMs = Date.now() - started;
    statusCode = response.statusCode;
    responseBody = response.bodySnippet;

    if (statusCode >= 200 && statusCode < 300) {
      await deps.db
        .updateTable('webhook_deliveries')
        .set({
          attempt,
          status: 'success',
          status_code: statusCode,
          duration_ms: durationMs,
          response_body: responseBody.slice(0, 2048),
          error: null,
          next_attempt_at: null,
          updated_at: new Date(),
        })
        .where('id', '=', delivery.id)
        .execute();
      if (endpoint) {
        await deps.db
          .updateTable('webhook_endpoints')
          .set({ consecutive_failures: 0 })
          .where('id', '=', endpoint.id)
          .execute();
      }
      deps.metrics?.webhookDeliveries.inc({ status: 'success' });
      return;
    }

    throw new WebhookHttpError(statusCode, responseBody);
  } catch (error) {
    const httpError = error instanceof WebhookHttpError ? error : null;
    const gone = httpError?.statusCode === 410;
    const finalAttempt = gone || attempt >= maxAttempts;

    await deps.db
      .updateTable('webhook_deliveries')
      .set({
        attempt,
        status: finalAttempt ? 'failed' : 'pending',
        status_code: statusCode,
        duration_ms: durationMs,
        response_body: responseBody.slice(0, 2048),
        error: (error as Error).message.slice(0, 1000),
        next_attempt_at: null,
        updated_at: new Date(),
      })
      .where('id', '=', delivery.id)
      .execute();

    if (finalAttempt) {
      deps.metrics?.webhookDeliveries.inc({ status: 'failed' });
      if (endpoint) await registerEndpointFailure(deps.db, endpoint.id, gone);
    }

    deps.logger?.warn(
      {
        deliveryId: delivery.id,
        eventId: event.id,
        attempt,
        maxAttempts,
        statusCode,
        err: error,
      },
      'Webhook delivery failed',
    );

    if (gone) throw new UnrecoverableError('Webhook endpoint returned 410 Gone');
    throw error instanceof Error ? error : new Error(String(error));
  }
}

function resolveSecret(deps: WebhookDeps, endpoint: EndpointRow | undefined, file: FileRow | undefined): string | null {
  const encrypted = endpoint?.secret_enc ?? file?.callback_secret_enc;
  if (!encrypted) return null;
  try {
    return decryptSecret(encrypted, deps.config.encryptionKey);
  } catch {
    return null;
  }
}

async function postJson(
  url: string,
  body: string,
  signature: string,
  eventId: string,
  config: AppConfig,
): Promise<{ statusCode: number; bodySnippet: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.WEBHOOK_TIMEOUT_MS);
  try {
    const response = await request(url, {
      method: 'POST',
      body,
      dispatcher: agentFor(config.WEBHOOK_ALLOW_PRIVATE),
      signal: controller.signal,
      headersTimeout: config.WEBHOOK_TIMEOUT_MS,
      bodyTimeout: config.WEBHOOK_TIMEOUT_MS,
      headers: {
        'content-type': 'application/json',
        'user-agent': 'file-service-webhooks/1.0',
        'x-event-id': eventId,
        'x-signature': signature,
      },
    });

    let snippet = '';
    try {
      for await (const chunk of response.body) {
        snippet += Buffer.from(chunk).toString('utf8');
        if (snippet.length >= 2048) {
          snippet = snippet.slice(0, 2048);
          response.body.destroy();
          break;
        }
      }
    } catch {
      // Response body is best-effort telemetry only.
    }
    return { statusCode: response.statusCode, bodySnippet: snippet };
  } finally {
    clearTimeout(timer);
  }
}

async function registerEndpointFailure(db: Db, endpointId: string, disableImmediately: boolean): Promise<void> {
  const updated = await db
    .updateTable('webhook_endpoints')
    .set({ consecutive_failures: sql`consecutive_failures + 1` })
    .where('id', '=', endpointId)
    .returningAll()
    .executeTakeFirst();
  if (!updated) return;
  if (disableImmediately || updated.consecutive_failures >= 10) {
    await db.updateTable('webhook_endpoints').set({ is_active: false }).where('id', '=', endpointId).execute();
  }
}

async function markDeliveryFailed(
  db: Db,
  deliveryId: string,
  attempt: number,
  code: string,
  message: string,
): Promise<void> {
  await db
    .updateTable('webhook_deliveries')
    .set({
      attempt,
      status: 'failed',
      error: `${code}: ${message}`.slice(0, 1000),
      updated_at: new Date(),
    })
    .where('id', '=', deliveryId)
    .execute();
}

export async function loadEventForTest(db: Db, eventId: string): Promise<EventRow | undefined> {
  return db.selectFrom('webhook_events').selectAll().where('id', '=', eventId).executeTakeFirst();
}

export function deliveryUrl(delivery: DeliveryRow): DeliveryRow['callback_url'] {
  return delivery.callback_url;
}

export const webhookErrors = Errors;
