import { sql } from 'kysely';
import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env';
import type { Db } from '../../db/client';
import type { StorageDriver } from '../../storage/types';
import type { QueueBundle } from '../../queues/queues';
import { enqueueDelivery, enqueueTask } from '../../queues/producers';
import { storageKeyOf } from '../../storage/keys';
import { releaseExpiredReservations } from '../quota/service';

export interface SweepDeps {
  db: Db;
  storage: StorageDriver;
  config: AppConfig;
  queues: QueueBundle;
  logger?: Logger;
}

export interface SweepReport {
  requeuedPending: number;
  recoveredStuck: number;
  releasedReservations: number;
  reenqueuedDeliveries: number;
  purgedFiles: number;
  orphanObjectsDeleted: number;
  quotaDriftUsers: number;
}

export async function runSweep(deps: SweepDeps): Promise<SweepReport> {
  const report: SweepReport = {
    requeuedPending: 0,
    recoveredStuck: 0,
    releasedReservations: 0,
    reenqueuedDeliveries: 0,
    purgedFiles: 0,
    orphanObjectsDeleted: 0,
    quotaDriftUsers: 0,
  };
  const now = Date.now();

  const stalePending = await deps.db
    .selectFrom('processing_jobs')
    .selectAll()
    .where('status', '=', 'pending')
    .where('created_at', '<', new Date(now - deps.config.SWEEP_PENDING_GRACE_MS))
    .limit(100)
    .execute();
  for (const job of stalePending) {
    try {
      await enqueueTask(deps.queues, job);
      report.requeuedPending += 1;
    } catch (error) {
      deps.logger?.warn({ err: error, jobId: job.id }, 'Sweeper failed to enqueue pending job');
    }
  }

  const stuck = await deps.db
    .selectFrom('processing_jobs')
    .selectAll()
    .where('status', '=', 'processing')
    .where('started_at', '<', new Date(now - deps.config.JOB_STALE_MS))
    .limit(50)
    .execute();
  for (const job of stuck) {
    const recovered = await deps.db
      .updateTable('processing_jobs')
      .set({ status: 'pending', started_at: null })
      .where('id', '=', job.id)
      .where('status', '=', 'processing')
      .returningAll()
      .executeTakeFirst();
    if (!recovered) continue;
    await enqueueTask(deps.queues, recovered).catch((error) => {
      deps.logger?.warn({ err: error, jobId: job.id }, 'Sweeper failed to recover stuck job');
    });
    report.recoveredStuck += 1;
  }

  report.releasedReservations = await releaseExpiredReservations(deps.db);

  const pendingDeliveries = await deps.db
    .selectFrom('webhook_deliveries')
    .selectAll()
    .where('status', '=', 'pending')
    .where('updated_at', '<', new Date(now - 30_000))
    .limit(50)
    .execute();
  for (const delivery of pendingDeliveries) {
    await enqueueDelivery(deps.queues, delivery.id, delivery.event_id, delivery.attempt, {
      attempts: deps.config.WEBHOOK_MAX_ATTEMPTS,
      baseDelayMs: deps.config.WEBHOOK_RETRY_BASE_MS,
    }).catch((error) => {
      deps.logger?.warn({ err: error, deliveryId: delivery.id }, 'Sweeper failed to enqueue webhook delivery');
    });
    report.reenqueuedDeliveries += 1;
  }

  const retentionCutoff = new Date(now - deps.config.RETENTION_DAYS * 86_400_000);
  const deletedFiles = await deps.db
    .selectFrom('files')
    .selectAll()
    .where('status', '=', 'deleted')
    .where('deleted_at', '<', retentionCutoff)
    .limit(50)
    .execute();
  for (const file of deletedFiles) {
    const artifacts = await deps.db.selectFrom('artifacts').selectAll().where('file_id', '=', file.id).execute();
    await deps.storage.delete(storageKeyOf(file.storage_key)).catch(() => undefined);
    for (const artifact of artifacts) {
      await deps.storage.delete(storageKeyOf(artifact.storage_key)).catch(() => undefined);
    }
    await deps.db.deleteFrom('files').where('id', '=', file.id).execute();
    report.purgedFiles += 1;
  }

  const orphanCutoff = new Date(now - 3_600_000);
  let scanned = 0;
  try {
    for await (const object of deps.storage.list('uploads/')) {
      scanned += 1;
      if (scanned > 500) break;
      if (object.lastModified > orphanCutoff) continue;
      const referenced = await deps.db
        .selectFrom('files')
        .select('id')
        .where('storage_key', '=', object.key)
        .executeTakeFirst();
      if (referenced) continue;
      await deps.storage.delete(storageKeyOf(object.key)).catch(() => undefined);
      report.orphanObjectsDeleted += 1;
    }
  } catch (error) {
    deps.logger?.warn({ err: error }, 'Sweeper orphan scan failed');
  }

  const usersWithUsage = await deps.db
    .selectFrom('users')
    .select(['id', 'storage_used_bytes', 'quota_bytes'])
    .where('storage_used_bytes', '>', 0)
    .limit(100)
    .execute();
  for (const user of usersWithUsage) {
    const sum = await deps.db
      .selectFrom('files')
      .select(sql<number>`COALESCE(SUM(size_bytes), 0)::bigint`.as('total'))
      .where('owner_id', '=', user.id)
      .where('status', '!=', 'deleted')
      .executeTakeFirst();
    const actual = Number(sum?.total ?? 0);
    const drift = user.storage_used_bytes - actual;
    if (drift !== 0) {
      report.quotaDriftUsers += 1;
      deps.logger?.warn({ userId: user.id, drift, used: user.storage_used_bytes, actual }, 'Quota drift detected');
    }
  }

  return report;
}
