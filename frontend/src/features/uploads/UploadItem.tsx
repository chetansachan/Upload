import { useEffect, useState } from 'react';
import { StopIcon } from '@primer/octicons-react';
import { Link } from 'react-router-dom';
import { Button, FileTile, ProgressBar } from '../../design-system/components/ui';
import { fileTile } from '../../lib/file-tile';
import { formatBytes, formatEta, formatSpeed } from '../../lib/format';
import { useFileQuery } from '../../lib/query/files';
import type { UploadRecord } from '../../lib/uploads/store';
import { StatusBadge } from '../shared/StatusBadge';
import styles from './upload.module.css';

function usePreviewUrl(file: File | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file || !file.type.startsWith('image/') || typeof URL.createObjectURL !== 'function') return;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return url;
}

const CANCELABLE = new Set(['queued', 'validating', 'uploading', 'retrying', 'paused']);

export function UploadItem({
  record,
  file,
  onCancel,
  onRetry,
}: {
  record: UploadRecord;
  file?: File;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
}) {
  const isAccepted = record.status === 'accepted' && Boolean(record.fileId);
  const processing = useFileQuery(record.fileId, { enabled: isAccepted });
  const serverFile = processing.data;
  const previewUrl = usePreviewUrl(file);

  const status = isAccepted ? (serverFile?.status ?? 'processing') : record.status;
  const retrying = record.status === 'retrying';
  const showProgress = record.status === 'uploading' || retrying || record.status === 'queued';
  const isImage = (file?.type ?? record.type).startsWith('image/');
  const serverFailed = isAccepted && serverFile?.status === 'failed';
  const tile = fileTile(file?.type ?? record.type, record.name, serverFailed ? 'failed' : undefined);

  return (
    <li className={styles.item} data-testid="upload-item" data-status={status}>
      <div className={styles.thumb} aria-hidden="true">
        {previewUrl && isImage ? (
          <img src={previewUrl} alt="" className={styles.thumbImage} />
        ) : (
          <FileTile className={styles.tile} label={tile.label} tone={tile.tone} />
        )}
      </div>
      <div className={styles.body}>
        <div className={styles.head}>
          <span className={styles.name} title={record.name}>
            {record.name}
          </span>
          <StatusBadge
            status={retrying ? 'retrying' : status}
            attempts={record.attempts}
            maxAttempts={record.maxAttempts}
          />
        </div>
        <div className={styles.meta}>
          <span>{formatBytes(record.size)}</span>
          {record.status === 'uploading' && record.speedBps ? <span>{formatSpeed(record.speedBps)}</span> : null}
          {record.status === 'uploading' && record.etaSeconds ? <span>{formatEta(record.etaSeconds)}</span> : null}
          {isAccepted ? <span>Processing on the server</span> : null}
        </div>
        {showProgress && !isAccepted ? (
          <ProgressBar value={record.progress} label={`Upload progress for ${record.name}`} />
        ) : null}
        {record.errorMessage ? (
          <p className={styles.error} role="alert">
            {record.errorCode ? <code className={styles.errorCode}>{record.errorCode}</code> : null} {record.errorMessage}
          </p>
        ) : null}
        {serverFailed ? (
          <p className={styles.error}>
            Processing failed. {record.fileId ? <Link to={`/files/${record.fileId}`}>View details</Link> : null}
          </p>
        ) : null}
        <div className={styles.actions}>
          {CANCELABLE.has(record.status) ? (
            <Button size="sm" variant="ghost" icon={<StopIcon size={14} />} onClick={() => onCancel(record.id)}>
              Cancel
            </Button>
          ) : null}
          {record.status === 'failed' ? (
            <Button size="sm" variant="secondary" onClick={() => onRetry(record.id)}>
              Retry upload
            </Button>
          ) : null}
          {record.status === 'paused' && record.pauseReason === 'quota' ? (
            <Button size="sm" variant="secondary" onClick={() => onRetry(record.id)}>
              Resume
            </Button>
          ) : null}
          {isAccepted && record.fileId ? (
            <Link className={styles.detailLink} to={`/files/${record.fileId}`}>
              Details
            </Link>
          ) : null}
        </div>
      </div>
    </li>
  );
}
