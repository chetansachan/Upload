import { Readable } from 'node:stream';
import { ProcessingError } from '../../shared/errors';
import { keys } from '../../storage/keys';
import { runPoppler } from './poppler';
import { withPdfTempFile } from './temp';
import type { TaskContext, TaskResult } from '../types';

export async function pdfTextTask(ctx: TaskContext, _params: unknown, signal: AbortSignal): Promise<TaskResult> {
  return withPdfTempFile(ctx, signal, async (inputPath) => {
    const { stdout } = await runPoppler(
      'pdftotext',
      ['-layout', '-enc', 'UTF-8', '-l', String(ctx.config.PDF_MAX_PAGES), inputPath, '-'],
      { timeoutMs: ctx.config.PDF_TIMEOUT_MS, signal, maxBuffer: ctx.config.PDF_MAX_TEXT_BYTES + 1024 * 1024 },
    );

    if (stdout.length === 0) {
      throw new ProcessingError('PDF_NO_TEXT', 'No extractable text in PDF', true);
    }

    const truncated = stdout.length > ctx.config.PDF_MAX_TEXT_BYTES;
    const text = truncated ? stdout.slice(0, ctx.config.PDF_MAX_TEXT_BYTES) : stdout;
    const body = Buffer.from(text, 'utf8');
    const key = keys.artifact(ctx.file.id, 'text', 'default', 'txt');
    await ctx.storage.putStream(key, Readable.from(body), { contentType: 'text/plain; charset=utf-8' });
    return {
      artifacts: [
        {
          kind: 'text',
          variant: 'default',
          storageKey: key,
          mime: 'text/plain; charset=utf-8',
          sizeBytes: body.length,
        },
      ],
      fileMetadata: { truncated },
    };
  });
}
