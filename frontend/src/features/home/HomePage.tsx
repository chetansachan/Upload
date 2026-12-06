import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { CheckIcon } from '@primer/octicons-react';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  FileTile,
  ProgressBar,
  Skeleton,
} from '../../design-system/components/ui';
import { useToast } from '../../design-system/components/toast';
import { ApiError, api } from '../../lib/api/client';
import { problemMessage } from '../../lib/api/problem';
import type { FileSummary } from '../../lib/api/types';
import {
  useActiveFilesQuery,
  useAttentionFiles,
  useFileQuery,
  useRecentFiles,
  useUsageQuery,
} from '../../lib/query/files';
import { queryKeys } from '../../lib/query/keys';
import { uploadManager } from '../../lib/uploads/instance';
import { formatBytes, formatRelative, middleEllipsis } from '../../lib/format';
import { fileTile, kindLabel } from '../../lib/file-tile';
import { needsAttention, statusChip } from '../../lib/file-status';
import { taskGerund } from '../../lib/pipeline/taskMeta';
import { Dropzone } from '../shared/Dropzone';
import { QuotaMeter } from '../shared/QuotaMeter';
import { UploadButton } from '../shared/UploadButton';
import { gsap, useGSAP } from '../../motion/gsap';
import { dur, ease, stagger } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/primitives';
import styles from './home.module.css';

const MAX_WORKING_ROWS = 3;
const MAX_RECENT_ROWS = 5;

function WorkingRow({ file }: { file: FileSummary }) {
  const detail = useFileQuery(file.id);
  const jobs = detail.data?.jobs ?? [];
  const total = jobs.length;
  const done = jobs.filter((job) => job.status === 'done').length;
  const current =
    jobs.find((job) => job.status === 'processing') ?? jobs.find((job) => job.status === 'pending');
  const tile = fileTile(file.detectedMime, file.originalName, file.status);
  const value =
    total === 0 ? 0.04 : Math.min(0.99, (done + (current?.status === 'processing' ? 0.5 : 0)) / total);
  const step =
    total === 0
      ? statusChip(file.status).detail
      : `${current ? taskGerund(current.task) : 'Finishing up'} · step ${Math.min(done + 1, total)} of ${total}`;

  return (
    <li className="list-row">
      <FileTile label={tile.label} tone={tile.tone} />
      <div className={styles.body}>
        <Link to={`/files/${file.id}`} className={styles.name} title={file.originalName}>
          {middleEllipsis(file.originalName, 48)}
        </Link>
        <span className={styles.meta}>{step}</span>
      </div>
      <div className={styles.progress}>
        <ProgressBar value={value} label={`Processing progress for ${file.originalName}`} />
      </div>
      <div className={styles.trailing}>
        <Chip tone={statusChip(file.status).tone}>{statusChip(file.status).label}</Chip>
      </div>
    </li>
  );
}

function RecentRow({
  file,
  onRetry,
  retrying,
}: {
  file: FileSummary;
  onRetry: (file: FileSummary) => void;
  retrying: boolean;
}) {
  const tile = fileTile(file.detectedMime, file.originalName, file.status);
  const chip = statusChip(file.status);

  return (
    <li className="list-row">
      <FileTile label={tile.label} tone={tile.tone} />
      <div className={styles.body}>
        <Link to={`/files/${file.id}`} className={styles.name} title={file.originalName}>
          {middleEllipsis(file.originalName, 48)}
        </Link>
        <span className={styles.meta}>
          {kindLabel(file.detectedMime)} · {formatBytes(file.sizeBytes)} · {formatRelative(file.createdAt)}
        </span>
      </div>
      <div className={styles.trailing}>
        <Chip tone={chip.tone}>{chip.label}</Chip>
        {needsAttention(file.status) ? (
          <Button size="sm" loading={retrying} onClick={() => onRetry(file)}>
            Try again
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function HomePage() {
  const usage = useUsageQuery();
  const active = useActiveFilesQuery();
  const recent = useRecentFiles(MAX_RECENT_ROWS);
  const attention = useAttentionFiles();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [retrying, setRetrying] = useState<string | null>(null);
  const homeRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  const quotaFull = usage.data ? usage.data.remainingBytes <= 0 : false;
  const attentionCount = attention.data?.items.length ?? 0;
  const working = (active.data?.items ?? []).slice(0, MAX_WORKING_ROWS);

  useGSAP(
    () => {
      if (reduced || !homeRef.current) return;
      gsap.fromTo(
        homeRef.current.querySelectorAll('[data-animate]'),
        { opacity: 0, y: 6 },
        { opacity: 1, y: 0, duration: dur.fast, stagger: stagger.each, ease: ease.standard },
      );
    },
    { scope: homeRef, dependencies: [reduced, recent.data, working.length] },
  );

  const onFiles = (files: File[]) => {
    const result = uploadManager.add(files);
    if (result.added.length > 0) {
      toast.push({
        title: `Added ${result.added.length} file${result.added.length === 1 ? '' : 's'} to the queue`,
        tone: 'info',
      });
    }
    if (result.duplicates > 0) {
      toast.push({
        title: `${result.duplicates} duplicate file${result.duplicates === 1 ? '' : 's'} skipped`,
        tone: 'warning',
      });
    }
  };

  const retry = async (file: FileSummary) => {
    setRetrying(file.id);
    try {
      const result = await api.reprocess(file.id);
      toast.push({
        title: result.enqueued > 0 ? `Reprocessing ${file.originalName}` : 'Nothing to reprocess',
        tone: 'info',
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.attentionFiles });
      await queryClient.invalidateQueries({ queryKey: ['files'] });
    } catch (error) {
      toast.push({
        title: 'Could not reprocess',
        description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
        tone: 'danger',
      });
    } finally {
      setRetrying(null);
    }
  };

  return (
    <div className="page" ref={homeRef}>
      <header className="page-header" data-animate>
        <div>
          <h1>Home</h1>
          <p className="page-subtitle">Upload a file and we will prepare it for you.</p>
        </div>
        <UploadButton disabled={quotaFull} />
      </header>

      <div className={styles.top} data-animate>
        <Dropzone
          wholeWindow
          onFiles={onFiles}
          disabled={quotaFull}
          disabledReason={quotaFull ? 'Storage is full. Free space in Usage to upload more.' : undefined}
        />
        <Card className={styles.storage} aria-label="Storage">
          <h2 className="card-title">Storage</h2>
          {usage.isLoading ? (
            <>
              <Skeleton height={34} width="70%" />
              <Skeleton height={10} />
            </>
          ) : usage.data ? (
            <QuotaMeter usage={usage.data} />
          ) : (
            <p className="error-text" role="alert">
              Could not load usage.{' '}
              <button type="button" className="btn" onClick={() => void usage.refetch()}>
                Retry
              </button>
            </p>
          )}
          <Link to="/usage" className={styles.storageLink}>
            View breakdown
          </Link>
        </Card>
      </div>

      {attentionCount > 0 ? (
        <div className={styles.banner} role="status" data-animate>
          <p className={styles.bannerText}>
            {attentionCount} file{attentionCount === 1 ? '' : 's'} need{attentionCount === 1 ? 's' : ''} your
            attention
          </p>
          <Link to="/files?status=failed" className={styles.bannerLink}>
            Review
          </Link>
        </div>
      ) : null}

      <Card aria-labelledby="working-title" data-animate>
        <div className="card-header">
          <h2 id="working-title" className="card-title">
            Working on now
          </h2>
          <span className="small muted">
            {working.length} file{working.length === 1 ? '' : 's'}
          </span>
        </div>
        {active.isLoading ? (
          <div className={styles.skeletonRow}>
            <Skeleton height={48} width={48} />
            <Skeleton height={14} width="40%" />
          </div>
        ) : working.length > 0 ? (
          <ul className={styles.rows}>
            {working.map((file) => (
              <WorkingRow key={file.id} file={file} />
            ))}
          </ul>
        ) : (
          <div className={styles.quiet}>
            <CheckIcon size={16} aria-hidden="true" />
            <span>Nothing is processing right now.</span>
          </div>
        )}
      </Card>

      <Card aria-labelledby="recent-title" data-animate>
        <div className="card-header">
          <h2 id="recent-title" className="card-title">
            Recent files
          </h2>
          <Link to="/files">View all files</Link>
        </div>
        {recent.isLoading ? (
          <div className={styles.skeletonRow}>
            <Skeleton height={48} width={48} />
            <Skeleton height={14} width="40%" />
          </div>
        ) : recent.data && recent.data.items.length > 0 ? (
          <ul className={styles.rows}>
            {recent.data.items.slice(0, MAX_RECENT_ROWS).map((file) => (
              <RecentRow key={file.id} file={file} onRetry={retry} retrying={retrying === file.id} />
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No files yet"
            description="Drop a file above and we will scan it, read it and prepare smaller copies."
          />
        )}
      </Card>
    </div>
  );
}
