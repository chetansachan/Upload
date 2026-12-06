import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadConfig } from './config/env.js';
import { buildApp } from './app.js';

// Bundled by tsup and registered as a Vercel function. The application stays
// transport-agnostic; the standalone listener remains in src/server.ts.
const appPromise = buildApp({ config: loadConfig() });

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const app = await appPromise;
  await app.ready();
  app.server.emit('request', request, response);
}
