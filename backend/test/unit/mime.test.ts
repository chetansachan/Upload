import { describe, expect, it } from 'vitest';
import {
  ALLOWED_MIME,
  DENIED_MIME,
  declaredMimeMismatch,
  isAllowedMime,
  normalizeMime,
} from '../../src/config/mime';

describe('MIME policy', () => {
  it('allows a strict set of raster image and PDF types', () => {
    for (const mime of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'application/pdf']) {
      expect(isAllowedMime(mime)).toBe(true);
    }
  });

  it('does not allow script-bearing formats', () => {
    for (const mime of ['image/svg+xml', 'text/html', 'application/xhtml+xml']) {
      expect(isAllowedMime(mime)).toBe(false);
      expect(DENIED_MIME.has(mime)).toBe(true);
    }
  });

  it('normalizes aliases and parameters', () => {
    expect(normalizeMime('IMAGE/JPG')).toBe('image/jpeg');
    expect(normalizeMime('image/png; charset=binary')).toBe('image/png');
    expect(normalizeMime('application/x-pdf')).toBe('application/pdf');
    expect(normalizeMime('')).toBeNull();
    expect(normalizeMime(undefined)).toBeNull();
  });

  it('ignores generic declared types but rejects explicit mismatches', () => {
    expect(declaredMimeMismatch(null, 'image/png')).toBe(false);
    expect(declaredMimeMismatch('application/octet-stream', 'image/png')).toBe(false);
    expect(declaredMimeMismatch('image/png', 'image/png')).toBe(false);
    expect(declaredMimeMismatch('image/jpg', 'image/jpeg')).toBe(false);
    expect(declaredMimeMismatch('image/png', 'image/jpeg')).toBe(true);
    expect(declaredMimeMismatch('application/pdf', 'image/png')).toBe(true);
  });

  it('maps every allowed type to an extension and kind', () => {
    for (const [mime, entry] of Object.entries(ALLOWED_MIME)) {
      expect(entry.ext.length).toBeGreaterThan(0);
      expect(['image', 'pdf']).toContain(entry.kind);
      expect(isAllowedMime(mime)).toBe(true);
    }
  });
});
