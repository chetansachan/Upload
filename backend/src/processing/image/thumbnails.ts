import { Readable } from 'node:stream';
import { keys } from '../../storage/keys';
import { mapImageError, openSharp } from './stream';
import type { TaskContext, TaskResult } from '../types';

export async function thumbnailImage(
  ctx: TaskContext,
  params: { widths?: number[] },
  signal: AbortSignal,
): Promise<TaskResult> {
  const widths = params.widths?.length ? params.widths : [128, 320, 640];
  const { base, dispose } = await openSharp(ctx, signal);
  try {
    const artifacts = await Promise.all(
      widths.map(async (width) => {
        const { data, info } = await base
          .clone()
          .resize({ width, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer({ resolveWithObject: true });
        const key = keys.artifact(ctx.file.id, 'thumbnail', `w${width}`, 'webp');
        await ctx.storage.putStream(key, Readable.from(data), { contentType: 'image/webp' });
        return {
          kind: 'thumbnail',
          variant: `w${width}`,
          storageKey: key,
          mime: 'image/webp',
          sizeBytes: data.length,
          width: info.width,
          height: info.height,
        };
      }),
    );
    return { artifacts };
  } catch (error) {
    mapImageError(error);
  } finally {
    dispose();
  }
}
