import net from 'node:net';
import type { Readable } from 'node:stream';
import { ProcessingError } from '../../shared/errors';
import type { ScanResult, Scanner } from './scanner';

const CHUNK = 64 * 1024;

export class ClamAvScanner implements Scanner {
  readonly name = 'clamav';

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly timeoutMs: number,
  ) {}

  async scan(stream: Readable, signal: AbortSignal): Promise<ScanResult> {
    const socket = net.connect({ host: this.host, port: this.port });
    socket.setTimeout(this.timeoutMs);
    const onAbort = () => socket.destroy(new Error('SCAN_ABORTED'));
    const onTimeout = () => socket.destroy(new ProcessingError('SCAN_TIMEOUT', 'clamd timed out', false));
    signal.addEventListener('abort', onAbort, { once: true });
    socket.once('timeout', onTimeout);

    try {
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('error', reject);
      });

      socket.write('zINSTREAM\0');

      for await (const chunk of stream) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        for (let offset = 0; offset < buffer.length; offset += CHUNK) {
          const slice = buffer.subarray(offset, offset + CHUNK);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(slice.length, 0);
          socket.write(length);
          if (!socket.write(slice)) await waitForDrain(socket);
        }
      }

      socket.write(Buffer.alloc(4));
      const response = (await readResponse(socket)).trim();
      const [status, signature] = response.split(/\s+/) as [string, string | undefined];

      if (status === 'stream:') {
        if (signature === 'OK') return { clean: true };
        if (signature === 'FOUND') return { clean: false, signature: response.split('FOUND')[1]?.trim() ?? response };
      }
      if (response.endsWith('OK')) return { clean: true };
      if (response.includes('FOUND')) {
        return { clean: false, signature: response.split('FOUND')[0]?.replace('stream:', '').trim() ?? response };
      }
      if (/INSTREAM size limit exceeded|File size limit exceeded/i.test(response)) {
        throw new ProcessingError('SCAN_TOO_LARGE', response, true);
      }
      throw new ProcessingError('SCAN_ERROR', `Unexpected clamd response: ${response}`, false);
    } catch (error) {
      if (error instanceof ProcessingError) throw error;
      throw new ProcessingError('SCAN_ERROR', (error as Error).message, false);
    } finally {
      signal.removeEventListener('abort', onAbort);
      socket.removeListener('timeout', onTimeout);
      socket.destroy();
    }
  }
}

function waitForDrain(socket: net.Socket): Promise<void> {
  return new Promise((resolve) => socket.once('drain', resolve));
}

function readResponse(socket: net.Socket): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      if (chunk.includes(0)) {
        resolve(Buffer.concat(chunks).toString('utf8').replace(/\0/g, ''));
      }
    });
    socket.once('error', reject);
    socket.once('end', () => resolve(Buffer.concat(chunks).toString('utf8').replace(/\0/g, '')));
  });
}
