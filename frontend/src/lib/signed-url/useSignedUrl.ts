import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { queryKeys } from '../query/keys';
import { signedUrlCache, type SignedUrlEntry } from './cache';

export interface SignedUrlOptions {
  enabled?: boolean;
  ttlSec?: number;
}

export function useSignedUrl(fileId: string, variant = 'original', options: SignedUrlOptions = {}) {
  const ttlSec = options.ttlSec ?? 300;
  return useQuery<SignedUrlEntry>({
    queryKey: [...queryKeys.signedUrl(fileId, variant), ttlSec],
    enabled: options.enabled ?? true,
    staleTime: Math.max(0, (ttlSec - 30) * 1000),
    gcTime: ttlSec * 1000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const key = `${fileId}:${variant}`;
      const cached = signedUrlCache.get(key);
      if (cached) return cached;
      const response = await api.downloadUrl(fileId, variant, ttlSec);
      const entry: SignedUrlEntry = { url: response.url, expiresAt: Date.parse(response.expiresAt) };
      signedUrlCache.set(key, entry);
      return entry;
    },
  });
}

export function invalidateSignedUrl(fileId: string, variant: string): void {
  signedUrlCache.delete(`${fileId}:${variant}`);
}

export async function triggerDownload(url: string, filename?: string): Promise<void> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Download request failed with status ${response.status}`);
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    if (filename) {
      anchor.download = filename;
    }
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 30_000);
  } catch {
    const anchor = document.createElement('a');
    anchor.href = url;
    if (filename) {
      anchor.download = filename;
    }
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }
}

export async function downloadVariant(
  fileId: string,
  variant = 'original',
  disposition: 'attachment' | 'inline' = 'attachment',
  filename?: string,
): Promise<void> {
  const response = await api.downloadUrl(fileId, variant, 300, disposition);
  await triggerDownload(response.url, filename ?? response.filename);
}
