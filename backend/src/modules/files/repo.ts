import type { Kysely, Transaction } from 'kysely';
import type { DB, FileRow, JobRow, JsonObject, ScanStatus } from '../../db/types';
import type { StorageKey } from '../../storage/keys';

export interface NewJobInput {
  id: string;
  task: string;
  params: JsonObject;
  paramsHash: string;
}

export interface NewFileInput {
  id: string;
  ownerId: string;
  originalName: string;
  declaredMime: string | null;
  detectedMime: string;
  ext: string;
  sizeBytes: number;
  checksumSha256: string;
  storageKey: StorageKey;
  scanStatus: ScanStatus;
  callbackUrl: string | null;
  callbackSecretEnc: string | null;
  jobs: NewJobInput[];
}

export async function insertFileWithJobs(tx: Transaction<DB>, input: NewFileInput): Promise<void> {
  await tx
    .insertInto('files')
    .values({
      id: input.id,
      owner_id: input.ownerId,
      original_name: input.originalName,
      declared_mime: input.declaredMime,
      detected_mime: input.detectedMime,
      ext: input.ext,
      size_bytes: input.sizeBytes,
      checksum_sha256: input.checksumSha256,
      storage_key: input.storageKey,
      status: 'pending',
      scan_status: input.scanStatus,
      callback_url: input.callbackUrl,
      callback_secret_enc: input.callbackSecretEnc,
    })
    .execute();

  for (const job of input.jobs) {
    await tx
      .insertInto('processing_jobs')
      .values({
        id: job.id,
        file_id: input.id,
        task: job.task,
        params: job.params,
        params_hash: job.paramsHash,
        status: 'pending',
        queue_job_id: job.id,
      })
      .execute();
  }
}

export async function getFile(db: Kysely<DB>, fileId: string): Promise<FileRow | undefined> {
  return db.selectFrom('files').selectAll().where('id', '=', fileId).executeTakeFirst();
}

export async function getOwnedFile(
  db: Kysely<DB>,
  fileId: string,
  ownerId: string,
): Promise<FileRow | undefined> {
  return db
    .selectFrom('files')
    .selectAll()
    .where('id', '=', fileId)
    .where('owner_id', '=', ownerId)
    .where('status', '!=', 'deleted')
    .executeTakeFirst();
}

export async function getOwnedFileIncludingDeleted(
  db: Kysely<DB>,
  fileId: string,
  ownerId: string,
): Promise<FileRow | undefined> {
  return db
    .selectFrom('files')
    .selectAll()
    .where('id', '=', fileId)
    .where('owner_id', '=', ownerId)
    .executeTakeFirst();
}

export interface ListFilesOptions {
  limit: number;
  cursor?: string;
  statuses?: string[];
}

export async function listFiles(
  db: Kysely<DB>,
  ownerId: string,
  options: ListFilesOptions,
): Promise<{ items: FileRow[]; nextCursor: string | null }> {
  let query = db
    .selectFrom('files')
    .selectAll()
    .where('owner_id', '=', ownerId)
    .where('status', '!=', 'deleted');

  if (options.statuses?.length) {
    query = query.where('status', 'in', options.statuses as FileRow['status'][]);
  }
  if (options.cursor) query = query.where('id', '<', options.cursor);

  const rows = await query.orderBy('id', 'desc').limit(options.limit + 1).execute();
  const page = rows.slice(0, options.limit);
  const nextCursor = rows.length > options.limit ? (page[page.length - 1]?.id ?? null) : null;
  return { items: page, nextCursor };
}

export async function jobsForFile(db: Kysely<DB>, fileId: string): Promise<JobRow[]> {
  return db
    .selectFrom('processing_jobs')
    .selectAll()
    .where('file_id', '=', fileId)
    .orderBy('created_at', 'asc')
    .execute();
}

export async function findAllArtifacts(db: Kysely<DB>, fileId: string) {
  return db.selectFrom('artifacts').selectAll().where('file_id', '=', fileId).orderBy('kind').orderBy('variant').execute();
}

export async function findArtifact(
  db: Kysely<DB>,
  fileId: string,
  kind: string,
  variant: string,
) {
  return db
    .selectFrom('artifacts')
    .selectAll()
    .where('file_id', '=', fileId)
    .where('kind', '=', kind)
    .where('variant', '=', variant)
    .executeTakeFirst();
}

export async function findIdempotencyKey(db: Kysely<DB>, userId: string, key: string) {
  return db
    .selectFrom('idempotency_keys')
    .selectAll()
    .where('user_id', '=', userId)
    .where('key', '=', key)
    .executeTakeFirst();
}

export async function claimIdempotencyKey(
  db: Kysely<DB>,
  userId: string,
  key: string,
  requestHash: string,
): Promise<{ owned: boolean; fileId: string | null; requestHash: string }> {
  const inserted = await db
    .insertInto('idempotency_keys')
    .values({ user_id: userId, key, request_hash: requestHash, file_id: null })
    .onConflict((oc) => oc.columns(['user_id', 'key']).doNothing())
    .returningAll()
    .executeTakeFirst();
  if (inserted) return { owned: true, fileId: inserted.file_id, requestHash: inserted.request_hash };
  const existing = await db
    .selectFrom('idempotency_keys')
    .selectAll()
    .where('user_id', '=', userId)
    .where('key', '=', key)
    .executeTakeFirstOrThrow();
  return { owned: false, fileId: existing.file_id, requestHash: existing.request_hash };
}

export async function releaseIdempotencyKey(db: Kysely<DB>, userId: string, key: string): Promise<void> {
  await db.deleteFrom('idempotency_keys').where('user_id', '=', userId).where('key', '=', key).execute();
}
