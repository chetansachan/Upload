import { describe, expect, it } from 'vitest';
import { parseRange } from '../../src/modules/downloads/service';

describe('parseRange', () => {
  it('parses a closed range', () => {
    expect(parseRange('bytes=0-99', 1000)).toEqual({ start: 0, end: 99 });
  });

  it('parses an open-ended range', () => {
    expect(parseRange('bytes=900-', 1000)).toEqual({ start: 900, end: 999 });
  });

  it('parses a suffix range', () => {
    expect(parseRange('bytes=-100', 1000)).toEqual({ start: 900, end: 999 });
  });

  it('clamps an end beyond the object size', () => {
    expect(parseRange('bytes=0-5000', 1000)).toEqual({ start: 0, end: 999 });
  });

  it('returns null for invalid or unsatisfiable ranges', () => {
    expect(parseRange(undefined, 1000)).toBeNull();
    expect(parseRange('bytes=1000-', 1000)).toBeNull();
    expect(parseRange('bytes=5-1', 1000)).toBeNull();
    expect(parseRange('bytes=-0', 1000)).toBeNull();
    expect(parseRange('items=0-1', 1000)).toBeNull();
    expect(parseRange('bytes=abc-def', 1000)).toBeNull();
    expect(parseRange('bytes=0-1', 0)).toBeNull();
  });

  it('handles the last byte', () => {
    expect(parseRange('bytes=999-999', 1000)).toEqual({ start: 999, end: 999 });
  });
});
