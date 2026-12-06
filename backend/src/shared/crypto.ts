import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
) => Promise<Buffer>;

export function sha256Hex(input: string | Buffer): string {
  return createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Hex(secret: string | Buffer, data: string | Buffer): string {
  return createHmac('sha256', secret).update(data).digest('hex');
}

export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function generateSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function hashRequest(value: unknown): string {
  return sha256Hex(canonicalJson(value));
}

// --- Passwords -------------------------------------------------------------

export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(plain, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(plain: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(plain, Buffer.from(saltHex, 'hex'), expected.length);
  return safeEqual(actual, expected);
}

// --- Symmetric encryption (webhook secrets at rest) ------------------------

export function deriveEncryptionKey(secret: string): Buffer {
  return createHash('sha256').update(secret).digest();
}

export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['enc', 'v1', iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join(
    ':',
  );
}

export function decryptSecret(value: string, key: Buffer): string {
  const parts = value.split(':');
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') {
    throw new Error('Invalid encrypted secret format');
  }
  const [, , ivB64, tagB64, dataB64] = parts;
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Invalid encrypted secret payload');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
}

// --- Signed download tokens ------------------------------------------------

export interface DownloadTokenPayload {
  fid: string;
  v: string;
  oid: string;
  exp: number;
  disp?: 'attachment' | 'inline';
}

export interface SigningKeyring {
  keys: Map<string, Buffer>;
  activeKid: string;
}

export function parseSigningKeys(spec: string): SigningKeyring {
  const keys = new Map<string, Buffer>();
  for (const entry of spec.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const idx = trimmed.indexOf(':');
    if (idx <= 0) throw new Error(`Invalid URL_SIGNING_KEYS entry: ${trimmed}`);
    const kid = trimmed.slice(0, idx);
    const secret = trimmed.slice(idx + 1);
    if (!secret) throw new Error(`Empty signing secret for kid ${kid}`);
    keys.set(kid, Buffer.from(secret, 'utf8'));
  }
  if (keys.size === 0) throw new Error('URL_SIGNING_KEYS must contain at least one kid:secret pair');
  const activeKid = [...keys.keys()][0] as string;
  return { keys, activeKid };
}

export function signDownloadToken(payload: DownloadTokenPayload, keyring: SigningKeyring): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = createHmac('sha256', keyring.keys.get(keyring.activeKid) as Buffer)
    .update(`${keyring.activeKid}.${body}`)
    .digest('base64url');
  return `${keyring.activeKid}.${body}.${signature}`;
}

export function verifyDownloadToken(
  token: string,
  keyring: SigningKeyring,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): DownloadTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [kid, body, signature] = parts;
  if (!kid || !body || !signature) return null;
  const key = keyring.keys.get(kid);
  if (!key) return null;
  const expected = createHmac('sha256', key).update(`${kid}.${body}`).digest();
  const given = Buffer.from(signature, 'base64url');
  if (!safeEqual(given, expected)) return null;
  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Partial<DownloadTokenPayload>;
  if (typeof p.exp !== 'number' || typeof p.fid !== 'string' || typeof p.v !== 'string' || typeof p.oid !== 'string') {
    return null;
  }
  if (p.exp <= nowSeconds) return null;
  return p as DownloadTokenPayload;
}
