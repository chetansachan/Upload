import { ProcessingError } from '../../shared/errors';
import { storageKeyOf } from '../../storage/keys';
import { cancelPendingJobs } from '../../modules/jobs/repo';
import { createScanner } from './scanner';
import type { TaskContext, TaskResult } from '../types';

export async function scanFile(ctx: TaskContext, _params: unknown, signal: AbortSignal): Promise<TaskResult> {
  const scanner = createScanner(ctx.config);
  const key = storageKeyOf(ctx.file.storage_key);
  const { stream } = await ctx.storage.getStream(key);
  const result = await scanner.scan(stream, signal);

  if (result.clean) {
    await ctx.db
      .updateTable('files')
      .set({ scan_status: result.skipped ? 'skipped' : 'clean' })
      .where('id', '=', ctx.file.id)
      .execute();
    return {};
  }

  await ctx.db
    .updateTable('files')
    .set({ scan_status: 'infected' })
    .where('id', '=', ctx.file.id)
    .execute();
  await cancelPendingJobs(ctx.db, ctx.file.id, ctx.job.id);
  await ctx.storage.delete(key).catch(() => undefined);
  throw new ProcessingError('INFECTED', `Malware detected: ${result.signature ?? 'unknown'}`, true);
}
