import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface ReceivedWebhook {
  body: string;
  headers: IncomingHttpHeaders;
  receivedAt: Date;
}

export interface WebhookReceiver {
  url: string;
  requests: ReceivedWebhook[];
  close: () => Promise<void>;
}

export interface ReceiverOptions {
  /** Fail this many initial requests with `failureStatus` before succeeding. */
  failFirst?: number;
  failureStatus?: number;
  delayMs?: number;
}

export async function startWebhookReceiver(options: ReceiverOptions = {}): Promise<WebhookReceiver> {
  const requests: ReceivedWebhook[] = [];
  let remainingFailures = options.failFirst ?? 0;

  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      requests.push({
        body: Buffer.concat(chunks).toString('utf8'),
        headers: request.headers,
        receivedAt: new Date(),
      });

      const respond = () => {
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          response.statusCode = options.failureStatus ?? 500;
          response.end('simulated failure');
          return;
        }
        response.statusCode = 200;
        response.end('ok');
      };
      if (options.delayMs) setTimeout(respond, options.delayMs);
      else respond();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}/webhook`;

  return {
    url,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
