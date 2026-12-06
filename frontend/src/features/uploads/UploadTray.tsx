import { useMemo, useState, type CSSProperties } from 'react';
import { ChevronDownIcon, ChevronUpIcon } from '@primer/octicons-react';
import { Link } from 'react-router-dom';
import { Button } from '../../design-system/components/ui';
import { useUploadCounts, useUploadRecords } from '../../lib/uploads/useUploads';
import { uploadManager } from '../../lib/uploads/instance';
import { useEnter } from '../../motion/primitives';
import { UploadItem } from './UploadItem';
import styles from './upload.module.css';

export function UploadTray() {
  const records = useUploadRecords();
  const counts = useUploadCounts();
  const [expanded, setExpanded] = useState(true);
  const ref = useEnter<HTMLElement>([records.length > 0]);

  const aggregate = useMemo(() => {
    const active = records.filter((record) => record.status !== 'accepted' && record.status !== 'failed');
    const loaded = active.reduce((sum, record) => sum + record.loaded, 0);
    const total = active.reduce((sum, record) => sum + record.total, 0);
    return total > 0 ? Math.round((loaded / total) * 100) : 0;
  }, [records]);

  if (records.length === 0) return null;

  const summaryParts = [];
  if (counts.uploading > 0) summaryParts.push(`${counts.uploading} uploading`);
  if (counts.accepted > 0) summaryParts.push(`${counts.accepted} processing`);
  if (counts.failed > 0) summaryParts.push(`${counts.failed} failed`);
  if (summaryParts.length === 0) summaryParts.push('Uploads complete');

  return (
    <aside ref={ref} className={styles.tray} aria-label="Uploads" data-motion="done">
      <button
        type="button"
        className={styles.trayHeader}
        aria-expanded={expanded}
        aria-controls="upload-tray-body"
        onClick={() => setExpanded((current) => !current)}
      >
        <span
          className={styles.ring}
          aria-hidden="true"
          style={
            {
              background: `conic-gradient(var(--color-surface-base) ${aggregate}%, var(--color-surface-track) ${aggregate}%)`,
            } as CSSProperties
          }
        >
          {aggregate}%
        </span>
        <span className={styles.trayTitle}>
          <span className={styles.traySummary}>{summaryParts.join(' · ')}</span>
          <span className={styles.trayMeta}>{records.length} in this session</span>
        </span>
        {expanded ? <ChevronDownIcon size={16} /> : <ChevronUpIcon size={16} />}
      </button>

      {expanded ? (
        <>
          <div className={styles.trayBody} id="upload-tray-body">
            <ul className={styles.list}>
              {records.slice(0, 5).map((record) => (
                <UploadItem
                  key={record.id}
                  record={record}
                  file={uploadManager.getFile(record.id)}
                  onCancel={(id) => uploadManager.cancel(id)}
                  onRetry={(id) => uploadManager.retry(id)}
                />
              ))}
            </ul>
          </div>
          <div className={styles.trayFooter}>
            <Link to="/uploads">View all uploads</Link>
            <Button size="sm" variant="ghost" onClick={() => uploadManager.clearFinished()}>
              Clear finished
            </Button>
          </div>
        </>
      ) : null}
    </aside>
  );
}
