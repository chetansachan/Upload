import { Readable } from 'node:stream';
import { keys } from '../../storage/keys';
import { parsePdfInfo, runPoppler } from './poppler';
import { withPdfTempFile } from './temp';
import type { TaskContext, TaskResult } from '../types';

export async function pdfInfoTask(ctx: TaskContext, _params: unknown, signal: AbortSignal): Promise<TaskResult> {
  return withPdfTempFile(ctx, signal, async (inputPath) => {
    const { stdout } = await runPoppler('pdfinfo', ['-enc', 'UTF-8', inputPath], {
      timeoutMs: ctx.config.PDF_TIMEOUT_MS,
      signal,
    });
    const info = parsePdfInfo(stdout);
    const body = Buffer.from(JSON.stringify(info));
    const key = keys.artifact(ctx.file.id, 'pdf_info', 'default', 'json');
    await ctx.storage.putStream(key, Readable.from(body), { contentType: 'application/json' });
    return {
      fileMetadata: { pdf: info },
      artifacts: [
        { kind: 'pdf_info', variant: 'default', storageKey: key, mime: 'application/json', sizeBytes: body.length },
      ],
    };
  });
}
