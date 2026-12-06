import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  deriveEncryptionKey,
  encryptSecret,
  hashPassword,
  parseSigningKeys,
  signDownloadToken,
  verifyDownloadToken,
  verifyPassword,
} from '../../src/shared/crypto';

const keyring = parseSigningKeys('k1:secret-one,k2:secret-two');
const now = Math.floor(Date.now() / 1000);

describe('download tokens', () => {
  it('round-trips a signed token', () => {
    const token = signDownloadToken({ fid: 'file-id', v: 'thumbnail:w320', oid: 'owner-id', exp: now + 60 }, keyring);
    const payload = verifyDownloadToken(token, keyring, now);
    expect(payload).toMatchObject({ fid: 'file-id', v: 'thumbnail:w320', oid: 'owner-id' });
  });

  it('rejects a tampered payload', () => {
    const token = signDownloadToken({ fid: 'file-id', v: 'original', oid: 'owner-id', exp: now + 60 }, keyring);
    const [kid, , signature] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ fid: 'other', v: 'original', oid: 'owner-id', exp: now + 60 })).toString(
      'base64url',
    );
    expect(verifyDownloadToken(`${kid}.${forged}.${signature}`, keyring, now)).toBeNull();
  });

  it('rejects an expired token', () => {
    const token = signDownloadToken({ fid: 'file-id', v: 'original', oid: 'owner-id', exp: now - 5 }, keyring);
    expect(verifyDownloadToken(token, keyring, now)).toBeNull();
  });

  it('rejects a token signed by an unknown key id', () => {
    const other = parseSigningKeys('k9:another-secret');
    const token = signDownloadToken({ fid: 'file-id', v: 'original', oid: 'owner-id', exp: now + 60 }, other);
    expect(verifyDownloadToken(token, keyring, now)).toBeNull();
  });

  it('supports key rotation by verifying older kids', () => {
    const rotated = parseSigningKeys('k2:secret-two,k3:secret-three');
    const token = signDownloadToken({ fid: 'f', v: 'original', oid: 'o', exp: now + 60 }, rotated);
    expect(verifyDownloadToken(token, keyring, now)).not.toBeNull();
    expect(verifyDownloadToken(token, rotated, now)).not.toBeNull();
  });

  it('rejects malformed tokens', () => {
    expect(verifyDownloadToken('nope', keyring, now)).toBeNull();
    expect(verifyDownloadToken('a.b', keyring, now)).toBeNull();
    expect(verifyDownloadToken('a.b.c', keyring, now)).toBeNull();
  });

  it('requires at least one signing key', () => {
    expect(() => parseSigningKeys('')).toThrow();
    expect(() => parseSigningKeys('nokid')).toThrow();
  });
});

describe('password hashing', () => {
  it('verifies the correct password and rejects the wrong one', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('produces a unique salt per hash', async () => {
    const a = await hashPassword('same-password');
    const b = await hashPassword('same-password');
    expect(a).not.toBe(b);
  });

  it('rejects malformed stored hashes', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
});

describe('webhook secret encryption', () => {
  it('round-trips with AES-256-GCM', () => {
    const key = deriveEncryptionKey('test-key');
    const encrypted = encryptSecret('super-secret', key);
    expect(encrypted.startsWith('enc:v1:')).toBe(true);
    expect(decryptSecret(encrypted, key)).toBe('super-secret');
  });

  it('fails to decrypt with the wrong key', () => {
    const encrypted = encryptSecret('super-secret', deriveEncryptionKey('a'));
    expect(() => decryptSecret(encrypted, deriveEncryptionKey('b'))).toThrow();
  });
});
