import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isStorageKey, keys, storageKeyOf } from '../../src/storage/keys';

const owner = randomUUID();
const file = randomUUID();

describe('branded storage keys', () => {
  it('mints deterministic original keys from server-side UUIDs', () => {
    expect(keys.original(owner, file)).toBe(`uploads/${owner}/${file}/original`);
  });

  it('mints artifact keys with sanitized components', () => {
    expect(keys.artifact(file, 'thumbnail', 'w320', 'webp')).toBe(`artifacts/${file}/thumbnail_w320.webp`);
  });

  it('rejects non-UUID identifiers', () => {
    expect(() => keys.original('../../etc', file)).toThrow();
    expect(() => keys.original(owner, 'not-a-uuid')).toThrow();
    expect(() => keys.artifact('nope', 'thumb', 'w1', 'webp')).toThrow();
  });

  it('rejects encoded traversal in artifact parts', () => {
    // Slashes are stripped, so the resulting key can never escape its prefix.
    const key = keys.artifact(file, '../evil', 'w32/0', 'webp');
    expect(key.startsWith(`artifacts/${file}/`)).toBe(true);
    expect(key.split('/')).toHaveLength(3);
    expect(key.includes('..')).toBe(false);
  });

  it('validates keys read back from the database', () => {
    expect(isStorageKey(`uploads/${owner}/${file}/original`)).toBe(true);
    expect(storageKeyOf(`uploads/${owner}/${file}/original`)).toBe(`uploads/${owner}/${file}/original`);
    expect(() => storageKeyOf('../etc/passwd')).toThrow();
    expect(() => storageKeyOf('/absolute/path')).toThrow();
    expect(() => storageKeyOf('uploads/../secret')).toThrow();
    expect(() => storageKeyOf('uploads/%2e%2e/secret')).toThrow();
    expect(() => storageKeyOf('uploads/a\u0000b')).toThrow();
  });
});
