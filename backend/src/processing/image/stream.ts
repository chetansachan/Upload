import sharp, { type Sharp } from 'sharp';
import { ProcessingError } from '../../shared/errors';
import { storageKeyOf } from '../../storage/keys';
import type { TaskContext } from '../types';

export interface SharpSource {
  base: Sharp;
  dispose: () => void;
}

export async function openSharp(ctx: TaskContext, signal: AbortSignal): Promise<SharpSource> {
  const { stream } = await ctx.storage.getStream(storageKeyOf(ctx.file.storage_key));
  const base = sharp({ limitInputPixels: 50_000_000, failOn: 'error', sequentialRead: true }).rotate();
  const onAbort = () => {
    stream.destroy(new Error('PROCESSING_ABORTED'));
    base.destroy();
  };
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });
  stream.on('error', () => base.destroy());
  stream.pipe(base);
  return {
    base,
    dispose: () => {
      signal.removeEventListener('abort', onAbort);
      base.destroy();
      stream.destroy();
    },
  };
}

export function mapImageError(error: unknown): never {
  if (error instanceof ProcessingError) throw error;
  const message = error instanceof Error ? error.message : String(error);
  if (/PROCESSING_ABORTED|aborted/i.test(message)) {
    throw new ProcessingError('PROCESSING_ABORTED', 'Processing aborted', false);
  }
  if (/unsupported image format|Input buffer|corrupt|premature end|Invalid|VipsForeignLoad|bad seek/i.test(message)) {
    throw new ProcessingError('IMAGE_DECODE_FAILED', message, true);
  }
  throw new ProcessingError('IMAGE_PROCESSING_FAILED', message, false);
}
