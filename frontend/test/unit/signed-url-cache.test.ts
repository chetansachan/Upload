import { describe, expect, it } from 'vitest';
import { SignedUrlCache } from '../../src/lib/signed-url/cache';

describe('SignedUrlCache', () => {
  it('returns an entry well before expiry', () => {
    const cache = new SignedUrlCache(30_000);
    cache.set('a', { url: 'https://cdn/a', expiresAt: 100_000 });
    expect(cache.get('a', 50_000)?.url).toBe('https://cdn/a');
  });

  it('evicts entries inside the safety window', () => {
    const cache = new SignedUrlCache(30_000);
    cache.set('a', { url: 'https://cdn/a', expiresAt: 100_000 });
    expect(cache.get('a', 80_000)).toBeUndefined();
    expect(cache.size()).toBe(0);
  });

  it('deletes and clears entries', () => {
    const cache = new SignedUrlCache();
    cache.set('a', { url: 'a', expiresAt: Date.now() + 600_000 });
    cache.set('b', { url: 'b', expiresAt: Date.now() + 600_000 });
    cache.delete('a');
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBeDefined();
    cache.clear();
    expect(cache.size()).toBe(0);
  });
});
