import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import pg from 'pg';

const { Pool } = pg;

/**
 * Minimal ordered SQL migrator. Migration files use the node-pg-migrate
 * `-- Up Migration` / `-- Down Migration` layout; only the up section is run.
 */
export async function runMigrations(databaseUrl: string, dir = resolve('migrations')): Promise<string[]> {
  const pool = new Pool({ connectionString: databaseUrl });
  const applied: string[] = [];
  try {
    await pool.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const files = (await readdir(dir)).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      const existing = await pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
      if (existing.rowCount) continue;
      const raw = await readFile(join(dir, file), 'utf8');
      const up = raw.split(/--\s*Down Migration/i)[0]?.replace(/--\s*Up Migration/i, '');
      if (!up || !up.trim()) continue;
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(up);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (error) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
  return applied;
}
