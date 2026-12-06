import pg from 'pg';
import { Kysely, PostgresDialect, type Transaction } from 'kysely';
import type { DB } from './types';
import type { AppConfig } from '../config/env';

const { Pool, types } = pg;

// bigint (int8) is returned as a string by node-postgres. Our byte counters
// stay far below Number.MAX_SAFE_INTEGER, so parse them as numbers.
types.setTypeParser(20, (value) => (value === null ? null : Number(value)));

export type Db = Kysely<DB>;
export type DbExecutor = Kysely<DB> | Transaction<DB>;

export interface DbHandle {
  db: Db;
  pool: pg.Pool;
}

export function createDb(config: AppConfig): DbHandle {
  const pool = new Pool({
    connectionString: config.DATABASE_URL,
    max: config.DATABASE_POOL_MAX,
  });
  const db = new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
  return { db, pool };
}

export async function closeDb(handle: DbHandle): Promise<void> {
  await handle.db.destroy();
}
