import formAutoContent from 'form-auto-content';
import { randomUUID } from 'node:crypto';

export interface MultipartPayload {
  payload: Buffer;
  headers: Record<string, string>;
}

/** Deterministic multipart body so tests can set an exact Content-Length. */
export function multipartBody(file: Buffer, filename: string, contentType: string): MultipartPayload {
  const boundary = `----file-service-${randomUUID()}`;
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  const payload = Buffer.concat([head, file, tail]);
  return {
    payload,
    headers: {
      'content-type': `multipart/form-data; boundary=${boundary}`,
      'content-length': String(payload.length),
    },
  };
}

/** Streamed multipart body (no Content-Length) for slow/streaming tests. */
export function streamingMultipart(file: Buffer, filename: string, contentType: string) {
  const form = formAutoContent({
    file: { value: file, options: { filename, contentType } },
  });
  return { payload: form.payload, headers: form.headers };
}

export function pngBuffer(seed = 0): Promise<Buffer> {
  // Imported lazily so unit tests that never touch sharp stay fast.
  return import('sharp').then(({ default: sharp }) =>
    sharp({
      create: {
        width: 320 + (seed % 7) * 2,
        height: 200 + (seed % 5) * 2,
        channels: 3,
        background: { r: (seed * 37) % 255, g: (seed * 71) % 255, b: (seed * 113) % 255 },
      },
    })
      .png()
      .toBuffer(),
  );
}

export function noisyPngBuffer(seed = 0): Promise<Buffer> {
  return import('sharp').then(({ default: sharp }) => {
    const width = 320;
    const height = 240;
    const pixels = Buffer.alloc(width * height * 3);
    let state = seed + 1;
    for (let i = 0; i < pixels.length; i += 1) {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      pixels[i] = state & 0xff;
    }
    return sharp(pixels, { raw: { width, height, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
  });
}
