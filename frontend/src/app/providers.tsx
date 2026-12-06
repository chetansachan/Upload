import { useEffect, useRef, useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api/client';
import { clearSession, ensureSession } from '../lib/api/auth';
import { useAuth } from '../lib/api/useAuth';
import { useActiveFilesQuery, optimisticSummary, patchFileInCaches } from '../lib/query/files';
import { queryKeys } from '../lib/query/keys';
import { useUsageQuery } from '../lib/query/files';
import { limitsFromUsage } from '../lib/uploads/limits';
import { setUploadLimits, uploadManager } from '../lib/uploads/instance';
import { useUploadRecords } from '../lib/uploads/useUploads';
import { ToastProvider, useToast } from '../design-system/components/toast';
import { TooltipProvider } from '../design-system/components/overlays';
import { resolveReducedMotion, usePreferences } from '../lib/preferences';
import type { FileDetail } from '../lib/api/types';

function AuthBootstrap() {
  useEffect(() => {
    void ensureSession();
  }, []);
  return null;
}

function PreferencesSync() {
  const preference = usePreferences((state) => state.reduceMotion);
  useEffect(() => {
    const apply = () => {
      document.documentElement.dataset.reduceMotion = resolveReducedMotion(preference) ? 'true' : 'false';
    };
    apply();
    if (preference !== 'system' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    query.addEventListener?.('change', apply);
    return () => query.removeEventListener?.('change', apply);
  }, [preference]);
  return null;
}

function UploadBridge() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const usage = useUsageQuery();

  useEffect(() => {
    if (usage.data) setUploadLimits(limitsFromUsage(usage.data));
  }, [usage.data]);

  useEffect(() => {
    uploadManager.setEvents({
      onAccepted(record) {
        const summary = optimisticSummary(record);
        if (summary) {
          queryClient.setQueryData<FileDetail>(queryKeys.file(summary.id), {
            ...summary,
            jobs: [],
            artifacts: [],
          });
          patchFileInCaches(queryClient, summary);
        }
        void queryClient.invalidateQueries({ queryKey: ['files', 'active'] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.usage });
      },
      onTerminal() {
        void queryClient.invalidateQueries({ queryKey: queryKeys.usage });
        void queryClient.invalidateQueries({ queryKey: ['files', 'active'] });
      },
      onQuotaExceeded() {
        toast.push({
          title: 'Storage is full',
          description: 'Uploads are paused. Free space, then resume the queue.',
          tone: 'danger',
          durationMs: 10_000,
        });
      },
      onAuthExpired() {
        clearSession();
        toast.push({ title: 'Session expired', description: 'Sign in again to continue uploading.', tone: 'danger' });
      },
    });
    return () => uploadManager.setEvents(undefined);
  }, [queryClient, toast]);

  return null;
}

function ConnectivityBridge() {
  const records = useUploadRecords();
  const uploading = records.some((record) =>
    ['queued', 'validating', 'uploading', 'retrying'].includes(record.status),
  );

  useEffect(() => {
    const offline = () => uploadManager.handleOffline();
    const online = () => uploadManager.handleOnline();
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);

  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  return null;
}

function CompletionAnnouncer() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const query = useActiveFilesQuery();
  const previous = useRef(new Set<string>());

  useEffect(() => {
    const current = new Set((query.data?.items ?? []).map((file) => file.id));
    for (const id of previous.current) {
      if (current.has(id)) continue;
      void api
        .getFile(id)
        .then((file) => {
          const ok = file.status === 'done';
          toast.push({
            title: `${file.originalName}: ${ok ? 'processing finished' : 'processing failed'}`,
            description: ok ? 'Artifacts are ready.' : 'Open the file for details and retry options.',
            tone: ok ? 'success' : 'danger',
          });
          void queryClient.invalidateQueries({ queryKey: queryKeys.usage });
        })
        .catch(() => undefined);
    }
    previous.current = current;
  }, [query.data, queryClient, toast]);

  return null;
}

function GlobalBridges() {
  return (
    <>
      <AuthBootstrap />
      <PreferencesSync />
      <UploadBridge />
      <ConnectivityBridge />
      <CompletionAnnouncer />
    </>
  );
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: 1, refetchOnWindowFocus: false },
      mutations: { retry: 0 },
    },
  });
}

export function Providers({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [fallback] = useState(createQueryClient);
  const queryClient = client ?? fallback;
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          <GlobalBridges />
          {children}
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export function useAuthState() {
  return useAuth();
}
