import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { FileIcon } from '@primer/octicons-react';
import { Button, Card, EmptyState, FileTile, Skeleton } from '../../design-system/components/ui';
import { api } from '../../lib/api/client';
import type { Page, FileSummary } from '../../lib/api/types';
import { fileTile } from '../../lib/file-tile';
import { useUsageQuery } from '../../lib/query/files';
import { formatBytes, formatRelative, middleEllipsis } from '../../lib/format';
import { QuotaMeter } from '../shared/QuotaMeter';
import styles from './usage.module.css';

export function UsagePage() {
  const usage = useUsageQuery();
  const files = useQuery<Page<FileSummary>>({
    queryKey: ['files', 'usage-breakdown'],
    queryFn: () => api.listFiles({ limit: 100 }),
  });

  const breakdown = useMemo(() => {
    const items = files.data?.items ?? [];
    const groups = { images: 0, pdfs: 0, other: 0 };
    for (const file of items) {
      if (file.detectedMime.startsWith('image/')) groups.images += file.sizeBytes;
      else if (file.detectedMime === 'application/pdf') groups.pdfs += file.sizeBytes;
      else groups.other += file.sizeBytes;
    }
    const largest = [...items].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 5);
    return { groups, largest };
  }, [files.data]);

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Usage</h1>
          <p className="page-subtitle">Quota, reserved bytes, and what is taking the most space.</p>
        </div>
      </header>

      {usage.isLoading ? (
        <Skeleton height={140} />
      ) : usage.isError || !usage.data ? (
        <Card>
          <p role="alert" className="error-text">
            Could not load usage.
          </p>
          <Button onClick={() => void usage.refetch()}>Retry</Button>
        </Card>
      ) : (
        <Card>
          <h2>Storage quota</h2>
          <QuotaMeter usage={usage.data} />
        </Card>
      )}

      <div className={styles.columns}>
        <Card>
          <h2>Breakdown</h2>
          {files.isLoading ? (
            <Skeleton height={80} />
          ) : files.isError ? (
            <p role="alert" className="error-text">
              Could not load files.
            </p>
          ) : (
            <dl className={styles.breakdown}>
              <div>
                <dt>Images</dt>
                <dd>{formatBytes(breakdown.groups.images)}</dd>
              </div>
              <div>
                <dt>PDFs</dt>
                <dd>{formatBytes(breakdown.groups.pdfs)}</dd>
              </div>
              <div>
                <dt>Other</dt>
                <dd>{formatBytes(breakdown.groups.other)}</dd>
              </div>
              <div>
                <dt>Reserved</dt>
                <dd>{formatBytes(usage.data?.reservedBytes ?? 0)}</dd>
              </div>
            </dl>
          )}
          <p className="small muted">Breakdown covers the 100 most recent files.</p>
        </Card>

        <Card>
          <h2>Largest files</h2>
          {files.isLoading ? (
            <Skeleton height={120} />
          ) : breakdown.largest.length === 0 ? (
            <EmptyState icon={<FileIcon size={20} />} title="No files yet" />
          ) : (
            <ul className={styles.largest}>
              {breakdown.largest.map((file) => {
                const tile = fileTile(file.detectedMime, file.originalName, file.status);
                return (
                  <li key={file.id}>
                    <FileTile label={tile.label} tone={tile.tone} />
                    <span className={styles.largestName}>
                      <Link to={`/files/${file.id}`}>{middleEllipsis(file.originalName, 38)}</Link>
                      <span className="small muted">{formatRelative(file.createdAt)}</span>
                    </span>
                    <span className="small muted">{formatBytes(file.sizeBytes)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
