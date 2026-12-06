import { describe, expect, it } from 'vitest';
import { safeDisplayName, contentDispositionHeader } from '../../src/shared/filenames';

describe('safeDisplayName', () => {
  it('strips path traversal segments', () => {
    const name = safeDisplayName('../../etc/passwd');
    expect(name.includes('/')).toBe(false);
    expect(name.includes('\\')).toBe(false);
    expect(name.includes('..')).toBe(false);
  });

  it('strips CRLF and control characters (header injection)', () => {
    const name = safeDisplayName('evil\r\nContent-Type: text/html\u0000.jpg');
    expect(name.includes('\r')).toBe(false);
    expect(name.includes('\n')).toBe(false);
    expect(name.includes('\u0000')).toBe(false);
  });

  it('falls back to "upload" for empty input', () => {
    expect(safeDisplayName(undefined)).toBe('upload');
    expect(safeDisplayName('   ')).toBe('upload');
  });

  it('caps very long names at 200 characters', () => {
    expect(safeDisplayName('a'.repeat(500)).length).toBe(200);
  });

  it('keeps normal names intact', () => {
    expect(safeDisplayName('holiday photo 2024.png')).toBe('holiday photo 2024.png');
  });
});

describe('contentDispositionHeader', () => {
  it('uses RFC 6266 encoding for non-ASCII names', () => {
    const header = contentDispositionHeader('日本語.png', 'attachment');
    expect(header).toContain('attachment;');
    expect(header).toContain("filename*=UTF-8''");
    expect(header.includes('\r')).toBe(false);
    expect(header.includes('\n')).toBe(false);
  });

  it('supports inline disposition', () => {
    expect(contentDispositionHeader('a.png', 'inline').startsWith('inline;')).toBe(true);
  });

  it('sanitizes before encoding', () => {
    const header = contentDispositionHeader('../../x.png');
    expect(header).not.toContain('../');
  });
});
