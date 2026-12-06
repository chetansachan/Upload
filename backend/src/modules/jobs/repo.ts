import type { Kysely, Transaction } from 'kysely';
import type { DB, ArtifactRow, JobRow } from '../../db/types';
import { newId } from '../../shared/ids';
import type { ArtifactInput, TaskName } from '../../processing/types';

export async function getJob(db: Kysely<DB>, jobId: string): Promise<JobRow | undefined> {
  return db.selectFrom('processing_jobs').selectAll().where('id', '=', jobId).executeTakeFirst();
}

export async function getJobsForFile(db: Kysely<DB>, fileId: string): Promise<JobRow[]> {
  return db.selectFrom('processing_jobs').selectAll().where('file_id', '=', fileId).orderBy('created_at', 'asc').execute();
}

/** Compare-and-set `PENDING -> PROCESSING`. Returns null for any duplicate delivery. */
export async function claimJob(db: Kysely<DB>, jobId: string): Promise<JobRow | null> {
  const now = new Date();
  return (
    (await db
      .updateTable('processing_jobs')
      .set({
        status: 'processing',
        started_at: now,
        last_attempt_at: now,
        attempts: (eb) => eb('attempts', '+', 1),
        error_code: null,
        error_message: null,
      })
      .where('id', '=', jobId)
      .where('status', '=', 'pending')
      .returningAll()
      .executeTakeFirst()) ?? null
  );
}

export async function markJobDone(tx: Transaction<DB>, jobId: string): Promise<void> {
  await tx
    .updateTable('processing_jobs')
    .set({ status: 'done', finished_at: new Date(), next_retry_at: null, error_code: null, error_message: null })
    .where('id', '=', jobId)
    .where('status', '=', 'processing')
    .execute();
}

export async function rescheduleJob(
  db: Kysely<DB>,
  jobId: string,
  errorCode: string,
  errorMessage: string,
  nextRetryAt: Date,
): Promise<void> {
  await db
    .updateTable('processing_jobs')
    .set({ status: 'pending', error_code: errorCode, error_message: errorMessage, next_retry_at: nextRetryAt })
    .where('id', '=', jobId)
    .where('status', '=', 'processing')
    .execute();
}

export async function markJobFailed(
  db: Kysely<DB>,
  jobId: string,
  errorCode: string,
  errorMessage: string,
): Promise<void> {
  await db
    .updateTable('processing_jobs')
    .set({ status: 'failed', finished_at: new Date(), error_code: errorCode, error_message: errorMessage })
    .where('id', '=', jobId)
    .execute();
}

export async function cancelPendingJobs(
  db: Kysely<DB>,
  fileId: string,
  exceptJobId: string,
): Promise<void> {
  await db
    .updateTable('processing_jobs')
    .set({ status: 'cancelled', finished_at: new Date() })
    .where('file_id', '=', fileId)
    .where('status', '=', 'pending')
    .where('id', '!=', exceptJobId)
    .execute();
}

export async function upsertArtifacts(
  tx: Transaction<DB>,
  fileId: string,
  jobId: string,
  artifacts: readonly ArtifactInput[],
): Promise<void> {
  for (const artifact of artifacts) {
    await tx
      .insertInto('artifacts')
      .values({
        id: newId(),
        file_id: fileId,
        job_id: jobId,
        kind: artifact.kind,
        variant: artifact.variant,
        storage_key: artifact.storageKey,
        mime: artifact.mime,
        size_bytes: artifact.sizeBytes,
        width: artifact.width ?? null,
        height: artifact.height ?? null,
        checksum: artifact.checksum ?? null,
      })
      .onConflict((oc) =>
        oc.columns(['file_id', 'kind', 'variant']).doUpdateSet({
          job_id: jobId,
          storage_key: artifact.storageKey,
          mime: artifact.mime,
          size_bytes: artifact.sizeBytes,
          width: artifact.width ?? null,
          height: artifact.height ?? null,
          checksum: artifact.checksum ?? null,
        }),
      )
      .execute();
  }
}

export async function listArtifacts(db: Kysely<DB>, fileId: string): Promise<ArtifactRow[]> {
  return db.selectFrom('artifacts').selectAll().where('file_id', '=', fileId).orderBy('kind').orderBy('variant').execute();
}

export async function insertDeadLetter(
  db: Kysely<DB>,
  job: { id: string; file_id: string; task: string; params: Record<string, unknown> },
  errorCode: string,
  errorMessage: string,
): Promise<void> {
  await db
    .insertInto('dead_letters')
    .values({
      id: newId(),
      job_id: job.id,
      file_id: job.file_id,
      task: job.task,
      error_code: errorCode,
      error_message: errorMessage,
      payload: job.params,
    })
    .execute();
}

export function taskQueueOf(task: TaskName): 'image' | 'pdf' | 'scan' {
  if (task === 'scan') return 'scan';
  if (task.startsWith('pdf_')) return 'pdf';
  return 'image';
}
