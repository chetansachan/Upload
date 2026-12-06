import dns from 'node:dns/promises';
import net from 'node:net';
import { Agent } from 'undici';
import ipaddr from 'ipaddr.js';
import { AppError } from '../../shared/errors';

export interface SsrfOptions {
  allowPrivate: boolean;
  allowHttp: boolean;
}

export interface SafeUrl {
  url: URL;
  addresses: string[];
}

const MAX_URL_LENGTH = 2048;

export function isPublicIp(input: string): boolean {
  let address: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    address = ipaddr.parse(input);
  } catch {
    return false;
  }
  if (address.kind() === 'ipv6') {
    const v6 = address as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) return isPublicIp(v6.toIPv4Address().toString());
  }
  return address.range() === 'unicast';
}

export async function assertSafeWebhookUrl(raw: string, options: SsrfOptions): Promise<SafeUrl> {
  if (!raw || raw.length > MAX_URL_LENGTH) {
    throw new AppError('WEBHOOK_URL_INVALID', 400, 'Webhook URL is missing or too long');
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError('WEBHOOK_URL_INVALID', 400, 'Webhook URL is not a valid absolute URL');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new AppError('WEBHOOK_URL_INVALID', 400, 'Webhook URL must use http or https');
  }
  if (url.protocol === 'http:' && !options.allowHttp) {
    throw new AppError('WEBHOOK_URL_INSECURE', 400, 'Plain http webhook URLs are not allowed');
  }
  if (url.username || url.password) {
    throw new AppError('WEBHOOK_URL_INVALID', 400, 'Webhook URLs must not contain credentials');
  }
  if (url.hash) {
    throw new AppError('WEBHOOK_URL_INVALID', 400, 'Webhook URLs must not contain fragments');
  }
  if (!options.allowPrivate) {
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    if (port !== 80 && port !== 443) {
      throw new AppError('WEBHOOK_URL_BLOCKED', 400, 'Webhook URL port is not allowed');
    }
  }

  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses: string[];
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      const records = await dns.lookup(host, { all: true, verbatim: true });
      addresses = records.map((record) => record.address);
    } catch {
      throw new AppError('WEBHOOK_DNS_FAILED', 400, 'Webhook host could not be resolved');
    }
  }

  if (addresses.length === 0) {
    throw new AppError('WEBHOOK_DNS_FAILED', 400, 'Webhook host has no addresses');
  }

  if (!options.allowPrivate) {
    const blocked = addresses.find((address) => !isPublicIp(address));
    if (blocked) {
      throw new AppError('WEBHOOK_URL_BLOCKED', 400, 'Webhook URL resolves to a private or reserved address', {
        address: blocked,
      });
    }
  }

  return { url, addresses };
}

/**
 * Undici agent whose `lookup` validates the address at connect time, which
 * defeats DNS rebinding: the checked address is the address connected to.
 */
export function createWebhookAgent(options: SsrfOptions): Agent {
  return new Agent({
    connect: {
      lookup(hostname: string, lookupOptions: any, callback: any) {
        dns.lookup(hostname, { all: true, verbatim: true }).then(
          (records) => {
            if (records.length === 0) {
              callback(new Error('SSRF_DNS_EMPTY'), '');
              return;
            }
            if (!options.allowPrivate) {
              const blocked = records.find((record) => !isPublicIp(record.address));
              if (blocked) {
                callback(new Error('SSRF_BLOCKED'), '');
                return;
              }
            }
            if (lookupOptions?.all) {
              callback(null, records);
              return;
            }
            const first = records[0]!;
            callback(null, first.address, first.family);
          },
          (error) => callback(error, ''),
        );
      },
    },
  });
}
