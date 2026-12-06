import { hmacSha256Hex, safeEqual } from '../../shared/crypto';

export function signWebhookPayload(secret: string, timestamp: number, body: string): string {
  return `t=${timestamp},v1=${hmacSha256Hex(secret, `${timestamp}.${body}`)}`;
}

export interface VerifyOptions {
  toleranceSeconds?: number;
  nowSeconds?: number;
}

export function verifyWebhookSignature(
  secret: string,
  header: string | undefined,
  body: string,
  options: VerifyOptions = {},
): boolean {
  if (!header) return false;
  const parts = header.split(',');
  let timestamp: number | null = null;
  let signature: string | null = null;
  for (const part of parts) {
    const [key, value] = part.split('=');
    if (key === 't' && value) timestamp = Number(value);
    if (key === 'v1' && value) signature = value;
  }
  if (timestamp === null || !signature || !Number.isFinite(timestamp)) return false;

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? 300;
  if (Math.abs(now - timestamp) > tolerance) return false;

  const expected = hmacSha256Hex(secret, `${timestamp}.${body}`);
  return safeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
}
