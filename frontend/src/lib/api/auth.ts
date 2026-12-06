import { apiUrl } from './base';
import type { AuthTokens, Role, TokenPayload } from './types';

const REFRESH_KEY = 'fileflow.refresh';

function storage(): Storage | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
    if (typeof sessionStorage !== 'undefined') return sessionStorage;
    return null;
  } catch {
    return null;
  }
}

function readStoredRefresh(): string | null {
  try {
    return (
      (typeof localStorage !== 'undefined' ? localStorage.getItem(REFRESH_KEY) : null) ??
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(REFRESH_KEY) : null)
    );
  } catch {
    return null;
  }
}

let accessToken: string | null = null;
let refreshToken: string | null = readStoredRefresh();
let ready = false;
let refreshing: Promise<boolean> | null = null;

export interface AuthSnapshot {
  ready: boolean;
  authenticated: boolean;
  role: Role | null;
  email: string | null;
  userId: string | null;
}

let snapshot: AuthSnapshot = {
  ready: false,
  authenticated: false,
  role: null,
  email: null,
  userId: null,
};
const listeners = new Set<() => void>();

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return atob(padded);
}

export function decodeToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) return null;
  try {
    const parsed = JSON.parse(decodeBase64Url(parts[1])) as Partial<TokenPayload>;
    if (!parsed.sub || !parsed.role) return null;
    return {
      sub: parsed.sub,
      role: parsed.role,
      typ: parsed.typ ?? 'access',
      ...(parsed.email ? { email: parsed.email } : {}),
      ...(typeof parsed.exp === 'number' ? { exp: parsed.exp } : {}),
    };
  } catch {
    return null;
  }
}

function rebuild(): void {
  const payload = accessToken ? decodeToken(accessToken) : null;
  snapshot = {
    ready,
    authenticated: Boolean(accessToken) && (payload?.typ ?? 'access') === 'access',
    role: payload?.role ?? null,
    email: payload?.email ?? null,
    userId: payload?.sub ?? null,
  };
}

function emit(): void {
  rebuild();
  for (const listener of listeners) listener();
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAuthSnapshot(): AuthSnapshot {
  return snapshot;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getRefreshToken(): string | null {
  return refreshToken;
}

export function setSession(tokens: AuthTokens): void {
  accessToken = tokens.accessToken;
  refreshToken = tokens.refreshToken;
  try {
    localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  } catch {}
  try {
    sessionStorage.setItem(REFRESH_KEY, tokens.refreshToken);
  } catch {}
  ready = true;
  emit();
}

export function clearSession(): void {
  accessToken = null;
  refreshToken = null;
  try {
    localStorage.removeItem(REFRESH_KEY);
  } catch {}
  try {
    sessionStorage.removeItem(REFRESH_KEY);
  } catch {}
  ready = true;
  emit();
}

export async function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing;
  if (!refreshToken) return false;

  refreshing = (async () => {
    try {
      const response = await fetch(apiUrl('/v1/auth/refresh'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!response.ok) {
        clearSession();
        return false;
      }
      const tokens = (await response.json()) as AuthTokens;
      setSession(tokens);
      return true;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();

  return refreshing;
}

export async function ensureSession(): Promise<void> {
  if (ready) return;
  if (!accessToken && refreshToken) {
    await refreshSession();
  }
  ready = true;
  emit();
}

export function markAuthReady(): void {
  ready = true;
  emit();
}
