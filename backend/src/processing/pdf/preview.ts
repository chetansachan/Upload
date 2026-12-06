import { Readable } from 'node:stream';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ProcessingError } from '../../shared/errors';
import { keys } from '../../storage/keys';
import { runPoppler } from './poppler';
import { withPdfTempFile } from './temp';
import type { TaskContext, TaskResult } from '../types';

export async function pdfPreviewTask(
  ctx: TaskContext,
  _params: unknown,
  signal: AbortSignal,
): Promise<TaskResult> {
  return withPdfTempFile(ctx, signal, async (inputPath, dir) => {
    const prefix = join(dir, 'preview');
    await runPoppler(
      'pdftoppm',
      ['-png', '-singlefile', '-f', '1', '-l', '1', '-r', '72', inputPath, prefix],
      { timeoutMs: ctx.config.PDF_TIMEOUT_MS, signal },
    );

    const pngPath = `${prefix}.png`;
    try {
      await access(pngPath);
    } catch {
      throw new ProcessingError('PDF_NO_PAGES', 'PDF produced no preview (no pages)', true);
    }

    const { data, info } = await sharp(pngPath, { limitInputPixels: 50_000_000, failOn: 'error' })
      .resize({ width: 640, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });

    const key = keys.artifact(ctx.file.id, 'preview', 'default', 'webp');
    await ctx.storage.putStream(key, Readable.from(data), { contentType: 'image/webp' });
    return {
      artifacts: [
        {
          kind: 'preview',
          variant: 'default',
          storageKey: key,
          mime: 'image/webp',
          sizeBytes: data.length,
          width: info.width,
          height: info.height,
        },
      ],
    };
  });
}
