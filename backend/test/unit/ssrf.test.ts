import { describe, expect, it } from 'vitest';
import { assertSafeWebhookUrl, isPublicIp } from '../../src/modules/webhooks/ssrf-guard';

describe('isPublicIp', () => {
  const cases: Array<[string, boolean]> = [
    ['8.8.8.8', true],
    ['1.1.1.1', true],
    ['93.184.216.34', true],
    ['127.0.0.1', false],
    ['10.1.2.3', false],
    ['172.16.0.1', false],
    ['172.31.255.254', false],
    ['192.168.1.10', false],
    ['169.254.169.254', false],
    ['0.0.0.0', false],
    ['100.64.0.1', false],
    ['224.0.0.1', false],
    ['::1', false],
    ['fe80::1', false],
    ['fc00::1', false],
    ['fd12:3456::1', false],
    ['::ffff:127.0.0.1', false],
    ['2606:4700:4700::1111', true],
    ['not-an-ip', false],
  ];

  for (const [ip, expected] of cases) {
    it(`${ip} -> ${expected ? 'public' : 'blocked'}`, () => {
      expect(isPublicIp(ip)).toBe(expected);
    });
  }
});

describe('assertSafeWebhookUrl', () => {
  const strict = { allowPrivate: false, allowHttp: false };
  const permissive = { allowPrivate: true, allowHttp: true };

  it('allows a private literal address only when explicitly permitted', async () => {
    await expect(assertSafeWebhookUrl('http://127.0.0.1:8080/hook', permissive)).resolves.toBeTruthy();
    await expect(assertSafeWebhookUrl('https://127.0.0.1/hook', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_BLOCKED',
    });
  });

  it('blocks the cloud metadata address', async () => {
    await expect(assertSafeWebhookUrl('https://169.254.169.254/latest/meta-data', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_BLOCKED',
    });
  });

  it('blocks private IPv4 and IPv6 ranges', async () => {
    for (const url of ['https://10.0.0.5/x', 'https://192.168.0.10/x', 'https://[::1]/x', 'https://[fd00::1]/x']) {
      await expect(assertSafeWebhookUrl(url, strict)).rejects.toMatchObject({ code: 'WEBHOOK_URL_BLOCKED' });
    }
  });

  it('rejects invalid schemes, credentials and fragments', async () => {
    await expect(assertSafeWebhookUrl('ftp://example.com/x', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_INVALID',
    });
    await expect(assertSafeWebhookUrl('file:///etc/passwd', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_INVALID',
    });
    await expect(assertSafeWebhookUrl('https://user:pass@example.com/x', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_INVALID',
    });
    await expect(assertSafeWebhookUrl('https://example.com/x#frag', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_INVALID',
    });
    await expect(assertSafeWebhookUrl('not a url', strict)).rejects.toMatchObject({ code: 'WEBHOOK_URL_INVALID' });
  });

  it('rejects plain http unless explicitly allowed', async () => {
    await expect(assertSafeWebhookUrl('http://10.0.0.1/x', { allowPrivate: true, allowHttp: false })).rejects.toMatchObject(
      { code: 'WEBHOOK_URL_INSECURE' },
    );
  });

  it('blocks non-standard ports when private addresses are not allowed', async () => {
    await expect(assertSafeWebhookUrl('https://8.8.8.8:8443/x', strict)).rejects.toMatchObject({
      code: 'WEBHOOK_URL_BLOCKED',
    });
  });

  it('normalizes a valid URL', async () => {
    const result = await assertSafeWebhookUrl('http://127.0.0.1:9090/hook?x=1', permissive);
    expect(result.url.toString()).toBe('http://127.0.0.1:9090/hook?x=1');
    expect(result.addresses).toEqual(['127.0.0.1']);
  });
});
