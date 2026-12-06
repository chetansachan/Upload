import { useEffect, useRef } from 'react';
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../api/client';
import type { FileDetail, FileFilters, FileSummary, Page, Usage } from '../api/types';
import { usePreferences } from '../preferences';
import { queryKeys } from './keys';

const ACTIVE_STATUSES = 'pending,processing';

export function isTerminalStatus(status: string): boolean {
  return status === 'done' || status === 'failed' || status === 'rejected' || status === 'deleted';
}

export function patchFileInCaches(queryClient: QueryClient, file: FileSummary): void {
  queryClient.setQueryData<FileDetail>(queryKeys.file(file.id), (current) =>
    current
      ? { ...current, ...file, jobs: current.jobs, artifacts: current.artifacts }
      : current,
  );

  queryClient.setQueriesData<InfiniteData<Page<FileSummary>>>(
    { predicate: (query) => query.queryKey[0] === 'files' && query.queryKey[1] === 'list' },
    (current) => {
      if (!current) return current;
      let changed = false;
      const pages = current.pages.map((page) => ({
        ...page,
        items: page.items.map((item) => {
          if (item.id !== file.id) return item;
          changed = true;
          return { ...item, ...file };
        }),
      }));
      return changed ? { ...current, pages } : current;
    },
  );

  queryClient.setQueryData<Page<FileSummary>>(queryKeys.activeFiles, (current) => {
    if (!current) return current;
    const exists = current.items.some((item) => item.id === file.id);
    let items = current.items.map((item) => (item.id === file.id ? { ...item, ...file } : item));
    items = items.filter((item) => !isTerminalStatus(item.status));
    if (!exists && !isTerminalStatus(file.status)) items = [file, ...items];
    return { ...current, items };
  });
}

export function optimisticSummary(record: {
  fileId?: string;
  name: string;
  size: number;
  type: string;
  createdAt: number;
}): FileSummary | null {
  if (!record.fileId) return null;
  return {
    id: record.fileId,
    status: 'pending',
    partial: false,
    originalName: record.name,
    declaredMime: record.type || null,
    detectedMime: record.type || 'application/octet-stream',
    sizeBytes: record.size,
    checksumSha256: '',
    scanStatus: 'pending',
    metadata: {},
    createdAt: new Date(record.createdAt).toISOString(),
    processedAt: null,
  };
}

export function useFilesQuery(filters: FileFilters, options: { enabled?: boolean } = {}) {
  const status = filters.status && filters.status !== 'all' ? filters.status : undefined;
  return useInfiniteQuery({
    queryKey: queryKeys.files(filters),
    initialPageParam: null as string | null,
    enabled: options.enabled ?? true,
    queryFn: ({ pageParam }) =>
      api.listFiles({
        limit: 24,
        cursor: pageParam ?? undefined,
        ...(status ? { status } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useFileQuery(id: string | undefined, options: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const pause = usePreferences((state) => state.pauseLiveUpdates);
  const startedAt = useRef(Date.now());

  const query = useQuery({
    queryKey: queryKeys.file(id ?? ''),
    enabled: Boolean(id) && (options.enabled ?? true),
    queryFn: () => api.getFile(id as string),
    refetchInterval: (current) => {
      const file = current.state.data;
      if (!file || isTerminalStatus(file.status) || pause) return false;
      return Date.now() - startedAt.current > 30_000 ? 5000 : 2000;
    },
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    if (query.data) patchFileInCaches(queryClient, query.data);
  }, [query.data, queryClient]);

  return query;
}

export function useActiveFilesQuery() {
  const queryClient = useQueryClient();
  const pause = usePreferences((state) => state.pauseLiveUpdates);
  const startedAt = useRef(Date.now());

  const query = useQuery<Page<FileSummary>>({
    queryKey: queryKeys.activeFiles,
    queryFn: () => api.listFiles({ status: ACTIVE_STATUSES, limit: 100 }),
    refetchInterval: (current) => {
      if (pause) return false;
      const items = current.state.data?.items ?? [];
      if (items.length === 0) return false;
      return Date.now() - startedAt.current > 30_000 ? 5000 : 2000;
    },
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    for (const file of query.data?.items ?? []) patchFileInCaches(queryClient, file);
  }, [query.data, queryClient]);

  return query;
}

/**
 * Files that need a human: anything the pipeline gave up on. Home shows this as
 * the "needs your attention" banner and links straight to the filtered library.
 */
export function useAttentionFiles() {
  return useQuery<Page<FileSummary>>({
    queryKey: queryKeys.attentionFiles,
    queryFn: () => api.listFiles({ status: 'failed,rejected', limit: 100 }),
    staleTime: 15_000,
  });
}

export function useUsageQuery(options: { enabled?: boolean } = {}) {
  return useQuery<Usage>({
    queryKey: queryKeys.usage,
    queryFn: () => api.usage(),
    enabled: options.enabled ?? true,
    staleTime: 10_000,
  });
}

export function useRecentFiles(limit = 8) {
  return useQuery<Page<FileSummary>>({
    queryKey: ['files', 'recent', limit],
    queryFn: () => api.listFiles({ limit }),
    staleTime: 5_000,
  });
}
