import type { Transaction } from 'kysely';
import { newId } from '../../shared/ids';
import { aggregateJobStatuses, buildPayloadData, type FileStatus } from './state-machine';
import type { DB, EventRow, FileRow } from '../../db/types';

/**
 * Must be called inside a transaction, after a task becomes terminal.
 * Locks the file row, aggregates task states, and — when every task is
 * terminal — finalizes the file and appends a webhook outbox event.
 */
export async function sweepFileStatus(
  tx: Transaction<DB>,
  fileId: string,
): Promise<{ event: EventRow | null; file: FileRow | null }> {
  const file = await tx.selectFrom('files').selectAll().where('id', '=', fileId).forUpdate().executeTakeFirst();
  if (!file) return { event: null, file: null };

  if (file.status === 'deleted' || file.status === 'rejected') {
    return { event: null, file };
  }

  // Already finalized — duplicate deliveries must not append another outbox event.
  if (file.processed_at && (file.status === 'done' || file.status === 'failed')) {
    return { event: null, file };
  }

  const jobs = await tx.selectFrom('processing_jobs').selectAll().where('file_id', '=', fileId).execute();
  const result = aggregateJobStatuses(
    jobs.map((job) => job.status),
    file.status as FileStatus,
    file.scan_status,
  );

  if (!result.allTerminal) {
    if (result.status !== file.status) {
      const updated = await tx
        .updateTable('files')
        .set({ status: result.status, version: file.version + 1 })
        .where('id', '=', fileId)
        .returningAll()
        .executeTakeFirst();
      return { event: null, file: updated ?? file };
    }
    return { event: null, file };
  }

  const artifacts = await tx.selectFrom('artifacts').selectAll().where('file_id', '=', fileId).execute();

  const eventId = newId();
  const eventType = result.status === 'done' ? 'file.processed' : 'file.failed';
  const payload = {
    id: eventId,
    type: eventType,
    createdAt: new Date().toISOString(),
    data: buildPayloadData({ file, status: result.status, partial: result.partial, artifacts, jobs }),
  };

  const event = await tx
    .insertInto('webhook_events')
    .values({
      id: eventId,
      type: eventType,
      file_id: file.id,
      owner_id: file.owner_id,
      payload,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const updatedFile = await tx
    .updateTable('files')
    .set({ status: result.status, processed_at: new Date(), version: file.version + 1 })
    .where('id', '=', fileId)
    .returningAll()
    .executeTakeFirst();

  return { event, file: updatedFile ?? file };
}
