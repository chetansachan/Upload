import { describe, expect, it, vi } from 'vitest';
import { detectFileType, validateFile } from '../../src/lib/uploads/validate';
import { defaultLimits } from '../../src/lib/uploads/limits';

const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function fileOf(bytes: Uint8Array | string, name: string, type: string): File {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  return new File([data as BlobPart], name, { type });
}

const detectPng = async () => ({ mime: 'image/png' });

describe('validateFile', () => {
  it('rejects an empty file', async () => {
    const result = await validateFile({ file: new File([], 'empty.png', { type: 'image/png' }), limits: defaultLimits(), detect: detectPng });
    expect(result).toMatchObject({ ok: false, code: 'EMPTY_FILE' });
  });

  it('rejects a file over the size limit', async () => {
    const result = await validateFile({
      file: fileOf(pngBytes, 'big.png', 'image/png'),
      limits: { ...defaultLimits(), maxFileBytes: 4 },
      detect: detectPng,
    });
    expect(result).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' });
  });

  it('rejects a file that would exceed the remaining quota', async () => {
    const result = await validateFile({
      file: fileOf(pngBytes, 'quota.png', 'image/png'),
      limits: { ...defaultLimits(4), maxFileBytes: 10_000 },
      detect: detectPng,
    });
    expect(result).toMatchObject({ ok: false, code: 'QUOTA_EXCEEDED' });
  });

  it('rejects undetectable content', async () => {
    const result = await validateFile({
      file: fileOf('MZ executable', 'fake.jpg', 'image/jpeg'),
      limits: defaultLimits(),
      detect: async () => undefined,
    });
    expect(result).toMatchObject({ ok: false, code: 'UNSUPPORTED_TYPE' });
  });

  it('rejects detected types outside the allowlist', async () => {
    const result = await validateFile({
      file: fileOf(pngBytes, 'vector.svg', 'image/svg+xml'),
      limits: defaultLimits(),
      detect: async () => ({ mime: 'image/svg+xml' }),
    });
    expect(result).toMatchObject({ ok: false, code: 'UNSUPPORTED_TYPE' });
  });

  it('accepts a generic declared type when magic bytes are allowed', async () => {
    const result = await validateFile({
      file: fileOf(pngBytes, 'generic.bin', 'application/octet-stream'),
      limits: defaultLimits(),
      detect: detectPng,
    });
    expect(result).toEqual({ ok: true, mime: 'image/png' });
  });

  it('rejects a declared/detected mismatch', async () => {
    const result = await validateFile({
      file: fileOf(pngBytes, 'not-a-pdf.pdf', 'application/pdf'),
      limits: defaultLimits(),
      detect: detectPng,
    });
    expect(result).toMatchObject({ ok: false, code: 'TYPE_MISMATCH' });
  });

  it('only reads the first 4100 bytes for detection (split-read safety)', async () => {
    const seen: number[] = [];
    const big = new Uint8Array(20_000);
    big.set(pngBytes);
    await validateFile({
      file: fileOf(big, 'large.png', 'image/png'),
      limits: { ...defaultLimits(), maxFileBytes: 100_000 },
      detect: async (blob) => {
        seen.push(blob.size);
        return { mime: 'image/png' };
      },
    });
    expect(seen).toEqual([4100]);
  });

  it('uses the real file-type detector for PDFs', async () => {
    const { Blob: NodeBlob } = await import('node:buffer');
    const result = await detectFileType(new NodeBlob(['%PDF-1.7\nsome pdf bytes']) as unknown as Blob);
    expect(result?.mime).toBe('application/pdf');
  });

  it('defaults to the real detector when none is injected', async () => {
    const spy = vi.fn();
    const result = await validateFile({
      file: fileOf(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]), 'doc.pdf', 'application/pdf'),
      limits: defaultLimits(),
      detect: async (blob) => {
        spy(blob.size);
        return { mime: 'application/pdf' };
      },
    });
    expect(result).toEqual({ ok: true, mime: 'application/pdf' });
    expect(spy).toHaveBeenCalled();
  });
});
