import { setSession, markAuthReady } from '../src/lib/api/auth';
import { createTokens, getDb, type MockUser } from '../src/mocks/state';

export function signInAs(role: 'user' | 'admin' = 'user'): MockUser {
  const user = [...getDb().users.values()].find((candidate) => candidate.role === role);
  if (!user) throw new Error(`No mock ${role} user`);
  setSession(createTokens(user));
  markAuthReady();
  return user;
}

export async function waitUntil(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('waitUntil timed out');
}

export function pngFile(name = 'photo.png', size = 2048): File {
  const bytes = new Uint8Array(Math.max(16, size));
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return new File([bytes], name, { type: 'image/png', lastModified: 1_700_000_000_000 });
}

export function pdfFile(name = 'report.pdf', size = 2048): File {
  const bytes = new Uint8Array(Math.max(16, size));
  bytes.set(new TextEncoder().encode('%PDF-1.7'), 0);
  return new File([bytes], name, { type: 'application/pdf', lastModified: 1_700_000_000_000 });
}
