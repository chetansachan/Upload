import { sql, type Kysely, type Transaction } from 'kysely';
import type { DB, ReservationRow } from '../../db/types';
import { newId } from '../../shared/ids';
import { Errors } from '../../shared/errors';
import { addMilliseconds } from '../../shared/clock';

export interface Reservation {
  id: string;
  userId: string;
  bytes: number;
  expiresAt: Date;
}

const DEFAULT_TTL_MS = 15 * 60 * 1000;

/** Pure quota predicate, shared with the SQL condition and property tests. */
export function canReserve(quotaBytes: number, usedBytes: number, reservedBytes: number, amount: number): boolean {
  return usedBytes + reservedBytes + amount <= quotaBytes;
}

/**
 * Atomically reserves quota. The conditional UPDATE is race-free: concurrent
 * uploads can never reserve more than the remaining quota.
 */
export async function reserveQuota(
  db: Kysely<DB>,
  userId: string,
  bytes: number,
  ttlMs = DEFAULT_TTL_MS,
): Promise<Reservation> {
  const expiresAt = addMilliseconds(new Date(), ttlMs);
  return db.transaction().execute(async (tx) => {
    const updated = await tx
      .updateTable('users')
      .set({ storage_reserved_bytes: sql<number>`storage_reserved_bytes + ${bytes}` })
      .where('id', '=', userId)
      .where(sql<boolean>`storage_used_bytes + storage_reserved_bytes + ${bytes} <= quota_bytes`)
      .returning(['id'])
      .executeTakeFirst();

    if (!updated) {
      const user = await tx
        .selectFrom('users')
        .select(['quota_bytes', 'storage_used_bytes', 'storage_reserved_bytes'])
        .where('id', '=', userId)
        .executeTakeFirst();
      const remaining = user
        ? Math.max(0, user.quota_bytes - user.storage_used_bytes - user.storage_reserved_bytes)
        : 0;
      throw Errors.quotaExceeded(remaining);
    }

    const reservation = await tx
      .insertInto('quota_reservations')
      .values({ id: newId(), user_id: userId, bytes, status: 'pending', expires_at: expiresAt })
      .returningAll()
      .executeTakeFirstOrThrow();

    return { id: reservation.id, userId, bytes, expiresAt };
  });
}

/**
 * Converts a reservation into actual usage inside the caller's transaction.
 * The quota check is authoritative here: a lying Content-Length cannot get
 * past it, and a failure rolls the reservation back to `pending`.
 */
export async function commitQuota(
  tx: Transaction<DB>,
  reservationId: string,
  fileId: string,
  actualBytes: number,
): Promise<void> {
  const reservation = await tx
    .updateTable('quota_reservations')
    .set({ status: 'committed', file_id: fileId })
    .where('id', '=', reservationId)
    .where('status', '=', 'pending')
    .returningAll()
    .executeTakeFirst();

  if (!reservation) return;

  const updated = await tx
    .updateTable('users')
    .set({
      storage_used_bytes: sql<number>`storage_used_bytes + ${actualBytes}`,
      storage_reserved_bytes: sql<number>`storage_reserved_bytes - ${reservation.bytes}`,
    })
    .where('id', '=', reservation.user_id)
    .where(
      sql<boolean>`storage_used_bytes + storage_reserved_bytes - ${reservation.bytes} + ${actualBytes} <= quota_bytes`,
    )
    .returning(['id'])
    .executeTakeFirst();

  if (!updated) throw Errors.quotaExceeded(0);
}

export async function releaseQuota(db: Kysely<DB>, reservationId: string): Promise<void> {
  await db.transaction().execute(async (tx) => {
    const reservation = await tx
      .updateTable('quota_reservations')
      .set({ status: 'released' })
      .where('id', '=', reservationId)
      .where('status', '=', 'pending')
      .returningAll()
      .executeTakeFirst();
    if (!reservation) return;
    await tx
      .updateTable('users')
      .set({ storage_reserved_bytes: sql<number>`GREATEST(storage_reserved_bytes - ${reservation.bytes}, 0)` })
      .where('id', '=', reservation.user_id)
      .execute();
  });
}

export async function listExpiredReservations(db: Kysely<DB>, limit = 100): Promise<ReservationRow[]> {
  return db
    .selectFrom('quota_reservations')
    .selectAll()
    .where('status', '=', 'pending')
    .where('expires_at', '<', new Date())
    .limit(limit)
    .execute();
}

export async function releaseExpiredReservations(db: Kysely<DB>, limit = 100): Promise<number> {
  const expired = await listExpiredReservations(db, limit);
  for (const reservation of expired) {
    await releaseQuota(db, reservation.id);
  }
  return expired.length;
}

export async function decrementUsage(db: Kysely<DB>, userId: string, bytes: number): Promise<void> {
  await db
    .updateTable('users')
    .set({ storage_used_bytes: sql<number>`GREATEST(storage_used_bytes - ${bytes}, 0)` })
    .where('id', '=', userId)
    .execute();
}

export interface QuotaSnapshot {
  userId: string;
  quotaBytes: number;
  usedBytes: number;
  reservedBytes: number;
  remainingBytes: number;
  actualBytes: number;
  driftBytes: number;
}

export async function quotaSnapshot(db: Kysely<DB>, userId: string): Promise<QuotaSnapshot | null> {
  const user = await db.selectFrom('users').selectAll().where('id', '=', userId).executeTakeFirst();
  if (!user) return null;
  const sum = await db
    .selectFrom('files')
    .select(sql<number>`COALESCE(SUM(size_bytes), 0)::bigint`.as('total'))
    .where('owner_id', '=', userId)
    .where('status', '!=', 'deleted')
    .executeTakeFirst();
  const actualBytes = Number(sum?.total ?? 0);
  return {
    userId,
    quotaBytes: user.quota_bytes,
    usedBytes: user.storage_used_bytes,
    reservedBytes: user.storage_reserved_bytes,
    remainingBytes: Math.max(0, user.quota_bytes - user.storage_used_bytes - user.storage_reserved_bytes),
    actualBytes,
    driftBytes: user.storage_used_bytes - actualBytes,
  };
}
