import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ProcessingError } from '../../shared/errors';

const execFileAsync = promisify(execFile);

export interface PopplerOptions {
  timeoutMs: number;
  maxBuffer?: number;
  signal?: AbortSignal;
}

export interface PopplerOutput {
  stdout: string;
  stderr: string;
}

interface ExecError extends NodeJS.ErrnoException {
  stderr?: string;
  killed?: boolean;
  signal?: NodeJS.Signals;
}

export async function runPoppler(
  binary: string,
  args: string[],
  options: PopplerOptions,
): Promise<PopplerOutput> {
  try {
    const result = (await execFileAsync(binary, args, {
      timeout: options.timeoutMs,
      maxBuffer: options.maxBuffer ?? 8 * 1024 * 1024,
      signal: options.signal,
      windowsHide: true,
      killSignal: 'SIGKILL',
      encoding: 'utf8',
    })) as unknown as { stdout: string; stderr: string };
    return { stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
  } catch (error) {
    throw mapPopplerError(binary, error);
  }
}

export function mapPopplerError(binary: string, error: unknown): ProcessingError {
  const err = error as ExecError;
  if (err.code === 'ENOENT') {
    return new ProcessingError('POPPLER_UNAVAILABLE', `${binary} is not installed`, true);
  }
  const diagnostic = `${err.stderr ?? ''} ${err.message ?? ''}`.toLowerCase();
  if (/password|encrypted/.test(diagnostic)) {
    return new ProcessingError('PDF_ENCRYPTED', 'PDF is encrypted', true);
  }
  if (err.killed || err.signal === 'SIGKILL' || err.name === 'AbortError' || err.code === 'ABORT_ERR') {
    return new ProcessingError('PDF_TIMEOUT', `${binary} timed out or was aborted`, false);
  }
  if (/maxbuffer/i.test(err.message ?? '')) {
    return new ProcessingError('PDF_OUTPUT_TOO_LARGE', `${binary} produced too much output`, true);
  }
  if (Number(err.code) === 1) {
    return new ProcessingError('PDF_CORRUPT', sanitize(`PDF could not be parsed: ${err.stderr ?? err.message}`), true);
  }
  return new ProcessingError('POPPLER_FAILED', sanitize(err.message ?? 'pdftoppm failed'), false);
}

function sanitize(message: string): string {
  return message.replace(/\s+/g, ' ').trim().slice(0, 500);
}

export interface PdfInfo {
  pages: number;
  encrypted: boolean;
  title?: string;
  producer?: string;
  creator?: string;
  pdfVersion?: string;
}

export function parsePdfInfo(stdout: string): PdfInfo {
  const pagesMatch = /^Pages:\s+(\d+)/m.exec(stdout);
  const pages = pagesMatch?.[1] ? Number(pagesMatch[1]) : 0;
  const encrypted = /^Encrypted:\s+yes/im.test(stdout);
  const title = /^Title:\s+(.*)$/m.exec(stdout)?.[1]?.trim();
  const producer = /^Producer:\s+(.*)$/m.exec(stdout)?.[1]?.trim();
  const creator = /^Creator:\s+(.*)$/m.exec(stdout)?.[1]?.trim();
  const pdfVersion = /^PDF version:\s+(.*)$/m.exec(stdout)?.[1]?.trim();
  return {
    pages,
    encrypted,
    ...(title ? { title } : {}),
    ...(producer ? { producer } : {}),
    ...(creator ? { creator } : {}),
    ...(pdfVersion ? { pdfVersion } : {}),
  };
}
