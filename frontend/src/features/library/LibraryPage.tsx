import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  DownloadIcon,
  ListUnorderedIcon,
  RowsIcon,
  SyncIcon,
  TrashIcon,
  XIcon,
} from '@primer/octicons-react';
import { Button, Card } from '../../design-system/components/ui';
import { Checkbox, Dialog } from '../../design-system/components/overlays';
import { useToast } from '../../design-system/components/toast';
import { api } from '../../lib/api/client';
import type { FileFilters, FileSummary } from '../../lib/api/types';
import { useFilesQuery } from '../../lib/query/files';
import { downloadVariant } from '../../lib/signed-url/useSignedUrl';
import { uploadManager } from '../../lib/uploads/instance';
import { Dropzone } from '../shared/Dropzone';
import { FileCard } from './FileCard';
import { Flip } from '../../motion/gsap';
import { dur, ease } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/primitives';
import { problemMessage } from '../../lib/api/problem';
import { ApiError } from '../../lib/api/client';
import ui from '../../design-system/components/ui.module.css';
import styles from './library.module.css';

function readFilters(params: URLSearchParams): FileFilters {
  const type = params.get('type');
  const sort = params.get('sort');
  const view = params.get('view');
  return {
    q: params.get('q') ?? '',
    type: type === 'images' || type === 'pdfs' ? type : 'all',
    status: params.get('status') ?? 'all',
    sort: sort === 'oldest' || sort === 'largest' || sort === 'name' ? sort : 'newest',
    view: view === 'list' ? 'list' : 'grid',
  };
}

export function LibraryPage() {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const query = useFilesQuery(filters);
  const deferredQuery = useDeferredValue(filters.q ?? '');
  const queryClient = useQueryClient();
  const toast = useToast();
  const reduced = useReducedMotion();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const virtualParentRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const updateParam = useCallback(
    (key: string, value: string) => {
      const next = new URLSearchParams(params);
      const isDefault =
        value === '' ||
        value === 'all' ||
        (key === 'view' && value === 'grid') ||
        (key === 'sort' && value === 'newest');
      if (isDefault) next.delete(key);
      else next.set(key, value);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  const filtered = useMemo(() => {
    const needle = deferredQuery.trim().toLowerCase();
    const list = items.filter((file) => {
      if (filters.type === 'images' && !file.detectedMime.startsWith('image/')) return false;
      if (filters.type === 'pdfs' && file.detectedMime !== 'application/pdf') return false;
      if (needle && !file.originalName.toLowerCase().includes(needle)) return false;
      return true;
    });
    const sorted = [...list];
    if (filters.sort === 'oldest') sorted.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    else if (filters.sort === 'largest') sorted.sort((a, b) => b.sizeBytes - a.sizeBytes);
    else if (filters.sort === 'name') sorted.sort((a, b) => a.originalName.localeCompare(b.originalName));
    else sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return sorted;
  }, [items, deferredQuery, filters.type, filters.sort]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => virtualParentRef.current,
    estimateSize: () => 64,
    overscan: 8,
  });

  useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !query.hasNextPage || query.isFetchingNextPage) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) void query.fetchNextPage();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [query.hasNextPage, query.isFetchingNextPage, query.fetchNextPage]);

  const toggleSelect = useCallback((id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const selectAll = (checked: boolean) => {
    setSelected(checked ? new Set(filtered.map((file) => file.id)) : new Set());
  };

  const setView = (next: 'grid' | 'list') => {
    if (reduced || filtered.length === 0) {
      updateParam('view', next);
      return;
    }
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-flip-id]'));
    if (nodes.length === 0) {
      updateParam('view', next);
      return;
    }
    const state = Flip.getState(nodes);
    flushSync(() => updateParam('view', next));
    Flip.from(state, { duration: dur.base, ease: ease.standard, absolute: true, nested: true });
  };

  const handleArrowNavigation = (event: KeyboardEvent<HTMLElement>, columns: number) => {
    const cards = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-file-card] a'));
    const index = cards.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    let next = index;
    if (event.key === 'ArrowRight') next = index + 1;
    else if (event.key === 'ArrowLeft') next = index - 1;
    else if (event.key === 'ArrowDown') next = index + columns;
    else if (event.key === 'ArrowUp') next = index - columns;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = cards.length - 1;
    else return;
    event.preventDefault();
    cards[Math.max(0, Math.min(cards.length - 1, next))]?.focus();
  };

  const bulkDownload = async () => {
    for (const id of selected) {
      try {
        const file = filtered.find((candidate) => candidate.id === id);
        await downloadVariant(id, 'original', 'attachment', file?.originalName);
      } catch (error) {
        toast.push({
          title: 'Could not download a file',
          description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again from the file page.',
          tone: 'danger',
        });
        break;
      }
    }
  };

  const bulkReprocess = async () => {
    setBusy(true);
    const ids = [...selected];
    const results = await Promise.allSettled(ids.map((id) => api.reprocess(id)));
    const failed = results.filter((result) => result.status === 'rejected').length;
    setBusy(false);
    toast.push({
      title: failed === 0 ? `Reprocessing ${ids.length} file${ids.length === 1 ? '' : 's'}` : `${failed} file(s) could not be reprocessed`,
      tone: failed === 0 ? 'info' : 'warning',
    });
    void queryClient.invalidateQueries({ queryKey: ['files'] });
  };

  const bulkDelete = async () => {
    setBusy(true);
    const ids = [...selected];
    const results = await Promise.allSettled(ids.map((id) => api.deleteFile(id)));
    const failed = results.filter((result) => result.status === 'rejected').length;
    setBusy(false);
    setDeleteOpen(false);
    setSelected(new Set());
    toast.push({
      title: failed === 0 ? `Deleted ${ids.length} file${ids.length === 1 ? '' : 's'}` : `${failed} file(s) could not be deleted`,
      tone: failed === 0 ? 'success' : 'danger',
    });
    void queryClient.invalidateQueries({ queryKey: ['files'] });
    void queryClient.invalidateQueries({ queryKey: ['usage'] });
  };

  const allSelected = filtered.length > 0 && filtered.every((file) => selected.has(file.id));
  const someSelected = filtered.some((file) => selected.has(file.id)) && !allSelected;
  const hasFilters = Boolean(filters.q) || filters.type !== 'all' || filters.status !== 'all';

  const renderCard = (file: FileSummary) => (
    <FileCard
      key={file.id}
      file={file}
      selected={selected.has(file.id)}
      onToggleSelect={toggleSelect}
      view={filters.view}
    />
  );

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Files</h1>
          <p className="page-subtitle">Every file you own, with live processing status.</p>
        </div>
        <Link to="/uploads" className="btn">
          Uploads
        </Link>
      </header>

      <section className={styles.toolbar} aria-label="File filters">
        <div className={styles.toolbarGroup}>
          <label className={styles.searchField}>
            <span className="visually-hidden">Search files</span>
            <input
              className={ui.input}
              type="search"
              placeholder="Search by name"
              value={filters.q}
              onChange={(event) => updateParam('q', event.target.value)}
            />
          </label>
          <label className={styles.selectField}>
            <span className="visually-hidden">Type</span>
            <select
              className={ui.input}
              value={filters.type}
              onChange={(event) => updateParam('type', event.target.value)}
            >
              <option value="all">All types</option>
              <option value="images">Images</option>
              <option value="pdfs">PDFs</option>
            </select>
          </label>
          <label className={styles.selectField}>
            <span className="visually-hidden">Status</span>
            <select
              className={ui.input}
              value={filters.status}
              onChange={(event) => updateParam('status', event.target.value)}
            >
              <option value="all">Any status</option>
              <option value="pending">Queued</option>
              <option value="processing">Processing</option>
              <option value="done">Done</option>
              <option value="failed">Failed</option>
            </select>
          </label>
          <label className={styles.selectField}>
            <span className="visually-hidden">Sort</span>
            <select
              className={ui.input}
              value={filters.sort}
              onChange={(event) => updateParam('sort', event.target.value)}
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="largest">Largest</option>
              <option value="name">Name</option>
            </select>
          </label>
        </div>

        <div className={styles.toolbarGroup}>
          <Checkbox
            checked={allSelected}
            indeterminate={someSelected}
            onCheckedChange={selectAll}
            label="Select all visible files"
          />
          <div className={styles.viewToggle} role="group" aria-label="View">
            <Button
              size="sm"
              variant={filters.view === 'grid' ? 'secondary' : 'ghost'}
              aria-pressed={filters.view === 'grid'}
              icon={<RowsIcon size={14} />}
              onClick={() => setView('grid')}
            >
              Grid
            </Button>
            <Button
              size="sm"
              variant={filters.view === 'list' ? 'secondary' : 'ghost'}
              aria-pressed={filters.view === 'list'}
              icon={<ListUnorderedIcon size={14} />}
              onClick={() => setView('list')}
            >
              List
            </Button>
          </div>
        </div>
      </section>

      {selected.size > 0 ? (
        <div className={styles.selectionBar} role="region" aria-label="Selected files">
          <span>{selected.size} selected</span>
          <Button size="sm" variant="ghost" icon={<DownloadIcon size={14} />} onClick={() => void bulkDownload()}>
            Download
          </Button>
          <Button size="sm" variant="ghost" icon={<SyncIcon size={14} />} loading={busy} onClick={() => void bulkReprocess()}>
            Reprocess
          </Button>
          <Button size="sm" variant="ghost" icon={<TrashIcon size={14} />} onClick={() => setDeleteOpen(true)}>
            Delete
          </Button>
          <Button size="sm" variant="ghost" icon={<XIcon size={14} />} onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      ) : null}

      {query.isLoading ? (
        <div className={styles.grid} aria-busy="true" aria-label="Loading files">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className={styles.skeletonCard} />
          ))}
        </div>
      ) : query.isError ? (
        <Card className={styles.errorCard}>
          <p role="alert" className="error-text">
            Could not load files. {query.error instanceof Error ? query.error.message : ''}
          </p>
          <Button onClick={() => void query.refetch()}>Retry</Button>
        </Card>
      ) : filtered.length === 0 ? (
        hasFilters ? (
          <Card>
            <div className={styles.emptyFilters}>
              <p>No files match these filters.</p>
              <Button
                variant="secondary"
                onClick={() => {
                  const next = new URLSearchParams(params);
                  for (const key of ['q', 'type', 'status']) next.delete(key);
                  setParams(next, { replace: true });
                }}
              >
                Clear filters
              </Button>
            </div>
          </Card>
        ) : (
          <Dropzone
            onFiles={(files) => uploadManager.add(files)}
            title="No files yet. Drop files here or choose files."
            wholeWindow
          />
        )
      ) : filters.view === 'grid' ? (
        <div
          className={styles.grid}
          onKeyDown={(event) => handleArrowNavigation(event, 4)}
          aria-label="Files"
        >
          {filtered.map(renderCard)}
        </div>
      ) : (
        <div
          ref={virtualParentRef}
          className={styles.virtualList}
          onKeyDown={(event) => handleArrowNavigation(event, 1)}
          aria-label="Files"
        >
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const file = filtered[virtualRow.index];
              if (!file) return null;
              return (
                <div
                  key={file.id}
                  className={styles.virtualRow}
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  <FileCard
                    file={file}
                    selected={selected.has(file.id)}
                    onToggleSelect={toggleSelect}
                    view="list"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div ref={sentinelRef} aria-hidden="true" />
      {query.hasNextPage ? (
        <div className={styles.loadMore}>
          <Button
            variant="secondary"
            loading={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            Load more
          </Button>
        </div>
      ) : filtered.length > 0 ? (
        <p className="small muted">All files loaded.</p>
      ) : null}

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${selected.size} file${selected.size === 1 ? '' : 's'}?`}
        description="Files are hidden immediately and their quota is released. Storage is purged after the retention window."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void bulkDelete()}>
              Delete files
            </Button>
          </>
        }
      >
        <p className="muted">This cannot be undone from the console.</p>
      </Dialog>
    </div>
  );
}
