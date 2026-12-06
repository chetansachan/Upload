import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { ProcessingError } from '../../shared/errors';
import { storageKeyOf } from '../../storage/keys';
import type { TaskContext } from '../types';

/**
 * Downloads the original into a per-job temp directory. Temp files are always
 * removed in `finally`, and the download is aborted with the job signal.
 */
export async function withPdfTempFile<T>(
  ctx: TaskContext,
  signal: AbortSignal,
  fn: (inputPath: string, dir: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'file-service-'));
  const inputPath = join(dir, 'input.pdf');
  const { stream } = await ctx.storage.getStream(storageKeyOf(ctx.file.storage_key));
  const onAbort = () => stream.destroy(new Error('PROCESSING_ABORTED'));
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    await pipeline(stream, createWriteStream(inputPath));
    if (signal.aborted) throw new ProcessingError('PROCESSING_ABORTED', 'Processing aborted', false);
    return await fn(inputPath, dir);
  } finally {
    signal.removeEventListener('abort', onAbort);
    stream.destroy();
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
