import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckIcon, FileIcon } from '@primer/octicons-react';
import { Card, EmptyState, Skeleton } from '../../design-system/components/ui';
import { useToast } from '../../design-system/components/toast';
import { useActiveFilesQuery, useRecentFiles, useUsageQuery } from '../../lib/query/files';
import { uploadManager } from '../../lib/uploads/instance';
import { useUploadRecords } from '../../lib/uploads/useUploads';
import { useAuth } from '../../lib/api/useAuth';
import { formatBytes, formatRelative, middleEllipsis } from '../../lib/format';
import { Dropzone } from '../shared/Dropzone';
import { QuotaMeter } from '../shared/QuotaMeter';
import { FileCard } from '../library/FileCard';
import { StatusBadge } from '../shared/StatusBadge';
import { gsap, useGSAP } from '../../motion/gsap';
import { dur, ease, stagger } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/primitives';
import styles from './home.module.css';

export function HomePage() {
  const auth = useAuth();
  const usage = useUsageQuery();
  const active = useActiveFilesQuery();
  const recent = useRecentFiles(8);
  const toast = useToast();
  const records = useUploadRecords();
  const quotaFull = usage.data ? usage.data.remainingBytes <= 0 : false;
  const homeRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (reduced || !homeRef.current) return;
      gsap.fromTo(
        homeRef.current.querySelectorAll('[data-animate]'),
        { opacity: 0, y: 6 },
        { opacity: 1, y: 0, duration: dur.fast, stagger: stagger.each, ease: ease.standard },
      );
    },
    { scope: homeRef, dependencies: [reduced, recent.data] },
  );

  const onFiles = (files: File[]) => {
    const result = uploadManager.add(files);
    if (result.added.length > 0) {
      toast.push({ title: `Added ${result.added.length} file${result.added.length === 1 ? '' : 's'} to the queue`, tone: 'info' });
    }
    if (result.duplicates > 0) {
      toast.push({ title: `${result.duplicates} duplicate file${result.duplicates === 1 ? '' : 's'} skipped`, tone: 'warning' });
    }
  };

  return (
    <div className="page" ref={homeRef}>
      <header className="page-header" data-animate>
        <div>
          <h1>Welcome back{auth.email ? `, ${auth.email.split('@')[0]}` : ''}</h1>
          <p className="page-subtitle">Continuous Risk Intelligence console. Stream assets, observe live pipelines, and verify outputs.</p>
        </div>
        <Link to="/files">Open library</Link>
      </header>

      <div className={styles.top} data-animate>
        <Card className={styles.dropCard}>
          <h2 className={styles.cardTitle}>Upload files</h2>
          <Dropzone
            wholeWindow
            onFiles={onFiles}
            disabled={quotaFull}
            disabledReason={quotaFull ? 'Storage is full. Free space in Usage to upload more.' : undefined}
          />
          {records.length > 0 ? (
            <p className={styles.queueNote}>
              {records.length} item{records.length === 1 ? '' : 's'} in this session ·{' '}
              <Link to="/uploads">Open uploads</Link>
            </p>
          ) : null}
        </Card>

        <Card>
          <h2 className={styles.cardTitle}>Storage</h2>
          {usage.isLoading ? (
            <>
              <Skeleton height={10} />
              <Skeleton height={12} width="70%" />
            </>
          ) : usage.data ? (
            <QuotaMeter usage={usage.data} />
          ) : (
            <p className="error-text" role="alert">
              Could not load usage. <button onClick={() => void usage.refetch()}>Retry</button>
            </p>
          )}
          <p className={styles.usageLink}>
            <Link to="/usage">View breakdown</Link>
          </p>
        </Card>
      </div>

      <section className={styles.section} aria-labelledby="processing-title" data-animate>
        <div className="row-between">
          <h2 id="processing-title">Processing now</h2>
          <span className="small muted">{active.data?.items.length ?? 0} active</span>
        </div>
        {active.isLoading ? (
          <Skeleton height={48} />
        ) : active.data && active.data.items.length > 0 ? (
          <ul className={styles.processingList}>
            {active.data.items.map((file) => (
              <li key={file.id} className={styles.processingItem}>
                <span className={styles.fileIcon} aria-hidden="true">
                  <FileIcon size={16} />
                </span>
                <Link to={`/files/${file.id}`} className="truncate">
                  {middleEllipsis(file.originalName, 46)}
                </Link>
                <span className="small muted">{formatBytes(file.sizeBytes)}</span>
                <span className="small muted">{formatRelative(file.createdAt)}</span>
                <StatusBadge status={file.status} />
              </li>
            ))}
          </ul>
        ) : (
          <div className={styles.quiet}>
            <CheckIcon size={16} aria-hidden="true" />
            <span className="muted">Nothing is processing right now.</span>
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="recent-title" data-animate>
        <div className="row-between">
          <h2 id="recent-title">Recent files</h2>
          <Link to="/files">View all</Link>
        </div>
        {recent.isLoading ? (
          <div className={styles.grid}>
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} height={220} />
            ))}
          </div>
        ) : recent.data && recent.data.items.length > 0 ? (
          <div className={styles.grid}>
            {recent.data.items.map((file) => (
              <FileCard key={file.id} file={file} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<FileIcon size={24} />}
            title="No files yet"
            description="Drop files above or choose files to get started."
          />
        )}
      </section>
    </div>
  );
}
