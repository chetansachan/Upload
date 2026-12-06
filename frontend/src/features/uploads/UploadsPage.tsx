import { Link } from 'react-router-dom';
import { Card, Button, EmptyState } from '../../design-system/components/ui';
import { uploadManager } from '../../lib/uploads/instance';
import { useUploadCounts, useUploadRecords } from '../../lib/uploads/useUploads';
import { Dropzone } from '../shared/Dropzone';
import { UploadItem } from './UploadItem';
import styles from './upload.module.css';

export function UploadsPage() {
  const records = useUploadRecords();
  const counts = useUploadCounts();
  const quotaPaused = records.some((record) => record.status === 'paused' && record.pauseReason === 'quota');

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>Uploads</h1>
          <p className="page-subtitle">
            {counts.uploading} uploading · {counts.accepted} processing · {counts.failed} failed
          </p>
        </div>
        <Button variant="secondary" onClick={() => uploadManager.clearFinished()} disabled={records.length === 0}>
          Clear finished
        </Button>
      </header>

      {quotaPaused ? (
        <div className={styles.pauseBanner} role="alert">
          <span>
            Uploads are paused because storage is full. <Link to="/usage">Manage storage</Link> to free space.
          </span>
          <Button size="sm" variant="secondary" onClick={() => uploadManager.resumePaused()}>
            Resume queue
          </Button>
        </div>
      ) : null}

      <Card>
        <Dropzone
          compact
          onFiles={(files) => uploadManager.add(files)}
          disabled={quotaPaused}
          disabledReason={quotaPaused ? 'Resume the queue after freeing storage.' : undefined}
        />
      </Card>

      {records.length === 0 ? (
        <EmptyState
          title="No uploads in this session"
          description="Files you upload appear here with progress, speed, and server processing status."
        />
      ) : (
        <Card>
          <ul className={styles.list}>
            {records.map((record) => (
              <UploadItem
                key={record.id}
                record={record}
                file={uploadManager.getFile(record.id)}
                onCancel={(id) => uploadManager.cancel(id)}
                onRetry={(id) => uploadManager.retry(id)}
              />
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
