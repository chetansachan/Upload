import { Readable } from 'node:stream';
import sharp from 'sharp';
import { keys, storageKeyOf } from '../../storage/keys';
import { mapImageError } from './stream';
import type { TaskContext, TaskResult } from '../types';

export async function inspectImage(ctx: TaskContext): Promise<TaskResult> {
  try {
    const { stream } = await ctx.storage.getStream(storageKeyOf(ctx.file.storage_key));
    // sharp 0.33 rejects a direct fs.ReadStream input; pipe into a configured
    // instance instead so the pixel limit and error handling still apply.
    const base = sharp({ limitInputPixels: 50_000_000, failOn: 'error' });
    stream.on('error', () => base.destroy());
    stream.pipe(base);
    const metadata = await base.metadata();
    const fileMetadata = {
      width: metadata.width ?? null,
      height: metadata.height ?? null,
      format: metadata.format ?? null,
      space: metadata.space ?? null,
      channels: metadata.channels ?? null,
      hasAlpha: metadata.hasAlpha ?? false,
      orientation: metadata.orientation ?? null,
      pages: metadata.pages ?? 1,
    };
    const body = Buffer.from(JSON.stringify(fileMetadata));
    const key = keys.artifact(ctx.file.id, 'metadata', 'default', 'json');
    await ctx.storage.putStream(key, Readable.from(body), { contentType: 'application/json' });
    return {
      fileMetadata,
      artifacts: [
        {
          kind: 'metadata',
          variant: 'default',
          storageKey: key,
          mime: 'application/json',
          sizeBytes: body.length,
        },
      ],
    };
  } catch (error) {
    mapImageError(error);
  }
}
