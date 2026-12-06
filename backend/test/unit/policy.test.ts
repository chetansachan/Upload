import { describe, expect, it } from 'vitest';
import { parseVariant, resolveTaskNames, variantLabel } from '../../src/modules/files/policy';

describe('resolveTaskNames', () => {
  it('returns the default image tasks', () => {
    expect(resolveTaskNames({ requested: undefined, kind: 'image', scanEnabled: false })).toEqual([
      'inspect',
      'thumbnail',
      'compress',
    ]);
  });

  it('returns the default PDF tasks', () => {
    expect(resolveTaskNames({ requested: undefined, kind: 'pdf', scanEnabled: false })).toEqual([
      'pdf_info',
      'pdf_text',
      'pdf_preview',
    ]);
  });

  it('always adds the scan task when scanning is enabled', () => {
    expect(resolveTaskNames({ requested: ['thumbnail'], kind: 'image', scanEnabled: true })).toEqual([
      'thumbnail',
      'scan',
    ]);
  });

  it('deduplicates requested tasks', () => {
    expect(resolveTaskNames({ requested: ['inspect', 'inspect'], kind: 'image', scanEnabled: false })).toEqual([
      'inspect',
    ]);
  });

  it('rejects tasks that do not apply to the detected type', () => {
    expect(() => resolveTaskNames({ requested: ['pdf_text'], kind: 'image', scanEnabled: false })).toThrow(
      /not supported/,
    );
    expect(() => resolveTaskNames({ requested: ['thumbnail'], kind: 'pdf', scanEnabled: false })).toThrow(
      /not supported/,
    );
  });

  it('rejects unknown task names', () => {
    expect(() => resolveTaskNames({ requested: ['rm-rf'], kind: 'image', scanEnabled: false })).toThrow();
  });
});

describe('parseVariant', () => {
  it('accepts original', () => {
    expect(parseVariant('original')).toEqual({ kind: 'original', variant: 'default' });
  });

  it('accepts kind:variant selectors', () => {
    expect(parseVariant('thumbnail:w320')).toEqual({ kind: 'thumbnail', variant: 'w320' });
    expect(parseVariant('compressed')).toEqual({ kind: 'compressed', variant: 'default' });
  });

  it('rejects traversal and injection attempts', () => {
    expect(() => parseVariant('../../etc/passwd')).toThrow();
    expect(() => parseVariant('thumbnail:w320/../x')).toThrow();
    expect(() => parseVariant('thumbnail:')).toThrow();
    expect(() => parseVariant('a:b:c')).toThrow();
    expect(() => parseVariant('')).toThrow();
  });

  it('labels variants canonically', () => {
    expect(variantLabel({ kind: 'original', variant: 'default' })).toBe('original');
    expect(variantLabel({ kind: 'thumbnail', variant: 'w320' })).toBe('thumbnail:w320');
  });
});
