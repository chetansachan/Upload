import { Readable } from 'node:stream';
import type { Sharp } from 'sharp';
import { keys } from '../../storage/keys';
import { mapImageError, openSharp } from './stream';
import type { TaskContext, TaskResult } from '../types';

interface OutputFormat {
  ext: string;
  mime: string;
  apply: (pipeline: Sharp) => Sharp;
}

function outputFor(mime: string): OutputFormat | null {
  switch (mime) {
    case 'image/jpeg':
      return {
        ext: 'jpg',
        mime: 'image/jpeg',
        apply: (pipeline) => pipeline.jpeg({ quality: 82, mozjpeg: true }),
      };
    case 'image/png':
      return {
        ext: 'png',
        mime: 'image/png',
        apply: (pipeline) => pipeline.png({ compressionLevel: 9, palette: true, quality: 85 }),
      };
    case 'image/webp':
      return { ext: 'webp', mime: 'image/webp', apply: (pipeline) => pipeline.webp({ quality: 80 }) };
    case 'image/avif':
      return { ext: 'avif', mime: 'image/avif', apply: (pipeline) => pipeline.avif({ quality: 50 }) };
    case 'image/gif':
      return { ext: 'webp', mime: 'image/webp', apply: (pipeline) => pipeline.webp({ quality: 80 }) };
    default:
      return null;
  }
}

export async function compressImage(ctx: TaskContext, _params: unknown, signal: AbortSignal): Promise<TaskResult> {
  const format = outputFor(ctx.file.detected_mime);
  if (!format) return { artifacts: [] };

  const { base, dispose } = await openSharp(ctx, signal);
  try {
    const { data, info } = await format.apply(base.clone()).toBuffer({ resolveWithObject: true });
    const key = keys.artifact(ctx.file.id, 'compressed', 'default', format.ext);
    await ctx.storage.putStream(key, Readable.from(data), { contentType: format.mime });
    return {
      artifacts: [
        {
          kind: 'compressed',
          variant: 'default',
          storageKey: key,
          mime: format.mime,
          sizeBytes: data.length,
          width: info.width,
          height: info.height,
        },
      ],
    };
  } catch (error) {
    mapImageError(error);
  } finally {
    dispose();
  }
}
