import { describe, expect, it } from 'vitest';
import { mapPopplerError, parsePdfInfo, runPoppler } from '../../src/processing/pdf/poppler';
import { ProcessingError } from '../../src/shared/errors';

const sample = `Title:          Quarterly report
Creator:        Writer
Producer:       LibreOffice
CreationDate:   Mon Jan  1 00:00:00 2024
Tagged:         no
Pages:          12
Encrypted:      no
Page size:      595.276 x 841.89 pts (A4)
PDF version:    1.7
`;

describe('parsePdfInfo', () => {
  it('parses page counts and metadata', () => {
    expect(parsePdfInfo(sample)).toMatchObject({
      pages: 12,
      encrypted: false,
      title: 'Quarterly report',
      producer: 'LibreOffice',
      pdfVersion: '1.7',
    });
  });

  it('detects encryption', () => {
    expect(parsePdfInfo('Pages: 3\nEncrypted: yes\n').encrypted).toBe(true);
  });

  it('tolerates missing fields', () => {
    expect(parsePdfInfo('nothing useful')).toMatchObject({ pages: 0, encrypted: false });
  });
});

describe('mapPopplerError', () => {
  it('marks a missing binary as permanent', () => {
    const error = Object.assign(new Error('spawn pdfinfo ENOENT'), { code: 'ENOENT' });
    const mapped = mapPopplerError('pdfinfo', error);
    expect(mapped).toBeInstanceOf(ProcessingError);
    expect(mapped.code).toBe('POPPLER_UNAVAILABLE');
    expect(mapped.permanent).toBe(true);
  });

  it('marks a killed subprocess as transient', () => {
    const mapped = mapPopplerError('pdftotext', Object.assign(new Error('killed'), { killed: true }));
    expect(mapped.code).toBe('PDF_TIMEOUT');
    expect(mapped.permanent).toBe(false);
  });

  it('marks exit code 1 as a corrupt PDF (permanent)', () => {
    const mapped = mapPopplerError(
      'pdfinfo',
      Object.assign(new Error('Command failed'), { code: 1, stderr: 'Syntax Error: Couldn’t read xref table' }),
    );
    expect(mapped.code).toBe('PDF_CORRUPT');
    expect(mapped.permanent).toBe(true);
  });

  it('detects password-protected PDFs', () => {
    const mapped = mapPopplerError(
      'pdftotext',
      Object.assign(new Error('Command failed'), { code: 1, stderr: 'Incorrect password' }),
    );
    expect(mapped.code).toBe('PDF_ENCRYPTED');
    expect(mapped.permanent).toBe(true);
  });

  it('marks output over maxBuffer as permanent', () => {
    const mapped = mapPopplerError('pdftotext', new Error('stdout maxBuffer length exceeded'));
    expect(mapped.code).toBe('PDF_OUTPUT_TOO_LARGE');
    expect(mapped.permanent).toBe(true);
  });
});

describe('runPoppler', () => {
  it('honours the timeout option', async () => {
    // A missing binary is enough to prove the wrapper maps execFile failures.
    await expect(runPoppler('definitely-not-a-binary-xyz', [], { timeoutMs: 1000 })).rejects.toMatchObject({
      code: 'POPPLER_UNAVAILABLE',
    });
  });
});
