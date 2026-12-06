import { describe, expect, it } from 'vitest';
import { signWebhookPayload, verifyWebhookSignature } from '../../src/modules/webhooks/signer';

const secret = 'whsec_test_secret';
const body = JSON.stringify({ id: 'evt_1', type: 'file.processed', data: { fileId: 'f1' } });
const now = Math.floor(Date.now() / 1000);

describe('webhook signatures', () => {
  it('verifies a fresh signature', () => {
    const header = signWebhookPayload(secret, now, body);
    expect(header).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
    expect(verifyWebhookSignature(secret, header, body, { nowSeconds: now })).toBe(true);
  });

  it('rejects a tampered body', () => {
    const header = signWebhookPayload(secret, now, body);
    expect(verifyWebhookSignature(secret, header, `${body} `, { nowSeconds: now })).toBe(false);
  });

  it('rejects the wrong secret', () => {
    const header = signWebhookPayload(secret, now, body);
    expect(verifyWebhookSignature('other', header, body, { nowSeconds: now })).toBe(false);
  });

  it('rejects stale and future timestamps (replay protection)', () => {
    expect(
      verifyWebhookSignature(secret, signWebhookPayload(secret, now - 1000, body), body, {
        nowSeconds: now,
        toleranceSeconds: 300,
      }),
    ).toBe(false);
    expect(
      verifyWebhookSignature(secret, signWebhookPayload(secret, now + 1000, body), body, {
        nowSeconds: now,
        toleranceSeconds: 300,
      }),
    ).toBe(false);
  });

  it('accepts a timestamp within the tolerance window', () => {
    expect(
      verifyWebhookSignature(secret, signWebhookPayload(secret, now - 100, body), body, {
        nowSeconds: now,
        toleranceSeconds: 300,
      }),
    ).toBe(true);
  });

  it('rejects malformed headers', () => {
    expect(verifyWebhookSignature(secret, undefined, body)).toBe(false);
    expect(verifyWebhookSignature(secret, 'garbage', body)).toBe(false);
    expect(verifyWebhookSignature(secret, 't=abc,v1=def', body)).toBe(false);
    expect(verifyWebhookSignature(secret, `t=${now}`, body)).toBe(false);
  });
});
