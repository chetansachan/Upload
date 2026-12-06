import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import type { DB, UserRow } from '../../db/types';
import { newId } from '../../shared/ids';
import { hashPassword, verifyPassword } from '../../shared/crypto';
import { Errors } from '../../shared/errors';

export interface CreateUserInput {
  email: string;
  password: string;
  quotaBytes: number;
  role?: 'user' | 'admin';
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function findUserByEmail(db: Kysely<DB>, email: string): Promise<UserRow | undefined> {
  return db.selectFrom('users').selectAll().where('email', '=', normalizeEmail(email)).executeTakeFirst();
}

export async function findUserById(db: Kysely<DB>, id: string): Promise<UserRow | undefined> {
  return db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
}

export async function createUser(db: Kysely<DB>, input: CreateUserInput): Promise<UserRow> {
  const email = normalizeEmail(input.email);
  const existing = await findUserByEmail(db, email);
  if (existing) throw Errors.conflict('EMAIL_TAKEN', 'An account with this email already exists');

  const passwordHash = await hashPassword(input.password);
  try {
    return await db
      .insertInto('users')
      .values({
        id: newId(),
        email,
        password_hash: passwordHash,
        role: input.role ?? 'user',
        quota_bytes: input.quotaBytes,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  } catch (error) {
    if ((error as { code?: string }).code === '23505') {
      throw Errors.conflict('EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw error;
  }
}

export async function verifyCredentials(
  db: Kysely<DB>,
  email: string,
  password: string,
): Promise<UserRow | null> {
  const user = await findUserByEmail(db, email);
  if (!user) {
    // Constant-ish work to avoid user enumeration through timing.
    await hashPassword(password);
    return null;
  }
  const ok = await verifyPassword(password, user.password_hash);
  return ok ? user : null;
}

export async function setQuota(db: Kysely<DB>, userId: string, quotaBytes: number): Promise<void> {
  await db.updateTable('users').set({ quota_bytes: quotaBytes }).where('id', '=', userId).execute();
}

export async function resetAllQuotas(db: Kysely<DB>, quotaBytes: number): Promise<void> {
  await db.updateTable('users').set({ quota_bytes: quotaBytes }).execute();
}

export const userSql = sql;
