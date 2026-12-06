import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  LinkIcon,
  SyncIcon,
  TrashIcon,
} from '@primer/octicons-react';
import { Button, Card, EmptyState, Input, Skeleton } from '../../design-system/components/ui';
import { Dialog, Popover, Tabs } from '../../design-system/components/overlays';
import { useToast } from '../../design-system/components/toast';
import { ApiError, api } from '../../lib/api/client';
import type { Artifact, DownloadUrl } from '../../lib/api/types';
import { problemMessage } from '../../lib/api/problem';
import { useFileQuery } from '../../lib/query/files';
import { queryKeys } from '../../lib/query/keys';
import { useSignedUrl, downloadVariant } from '../../lib/signed-url/useSignedUrl';
import { formatBytes, formatRelative, middleEllipsis } from '../../lib/format';
import { buildPipelineGraph } from '../../lib/pipeline/buildPipelineGraph';
import { StatusBadge } from '../shared/StatusBadge';
import { ExpiryPicker, expirySeconds } from '../shared/ExpiryPicker';
import { PipelineGraph } from './PipelineGraph';
import { CompareSlider } from './CompareSlider';
import styles from './detail.module.css';

const MAX_SHARE_TTL = 3600;

export function FileDetailPage() {
  const { id } = useParams<{ id: string }>();
  const fileQuery = useFileQuery(id);
  const file = fileQuery.data;
  const isImage = file ? file.detectedMime.startsWith('image/') : false;
  const compressedArtifact = file?.artifacts.find((artifact) => artifact.kind === 'compressed');
  const previewArtifact = file?.artifacts.find((artifact) => artifact.kind === 'preview');

  const original = useSignedUrl(id ?? '', 'original', { enabled: Boolean(id) && isImage });
  const compressed = useSignedUrl(id ?? '', 'compressed', { enabled: Boolean(id) && Boolean(compressedArtifact) });
  const preview = useSignedUrl(id ?? '', 'preview', { enabled: Boolean(id) && Boolean(previewArtifact) });

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [shareExpiry, setShareExpiry] = useState('300');
  const [share, setShare] = useState<DownloadUrl | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  const graph = useMemo(() => (file ? buildPipelineGraph(file) : null), [file]);

  if (!id) {
    return (
      <div className="page">
        <EmptyState title="File not found" description="The file id is missing from the URL." />
      </div>
    );
  }

  if (fileQuery.isLoading) {
    return (
      <div className="page">
        <Skeleton height={40} width="40%" />
        <Skeleton height={320} />
      </div>
    );
  }

  if (fileQuery.isError || !file) {
    return (
      <div className="page">
        <Card>
          <p role="alert" className="error-text">
            Could not load this file.{' '}
            {fileQuery.error instanceof Error ? fileQuery.error.message : ''}
          </p>
          <div className="row">
            <Button onClick={() => void fileQuery.refetch()}>Retry</Button>
            <Link to="/files">Back to library</Link>
          </div>
        </Card>
      </div>
    );
  }

  const reprocess = async () => {
    setReprocessing(true);
    try {
      const result = await api.reprocess(file.id);
      toast.push({
        title: result.enqueued > 0 ? `Reprocessing ${result.enqueued} task(s)` : 'Nothing to reprocess',
        tone: 'info',
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.file(file.id) });
      void queryClient.invalidateQueries({ queryKey: ['files'] });
    } catch (error) {
      toast.push({
        title: 'Could not reprocess',
        description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
        tone: 'danger',
      });
    } finally {
      setReprocessing(false);
    }
  };

  const createShare = async () => {
    setSharing(true);
    setShareError(null);
    try {
      const response = await api.downloadUrl(file.id, 'original', expirySeconds(shareExpiry));
      setShare(response);
      setCopied(false);
    } catch (error) {
      setShareError(error instanceof ApiError ? problemMessage(error.problem) : 'Could not create a link.');
      setShare(null);
    } finally {
      setSharing(false);
    }
  };

  const copyShare = async () => {
    if (!share) return;
    const fullUrl = share.url.startsWith('http')
      ? share.url
      : new URL(share.url, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      toast.push({
        title: 'Link copied',
        description: `Expires ${formatRelative(share.expiresAt)}.`,
        tone: 'success',
      });
    } catch {
      toast.push({
        title: 'Copy failed',
        description: 'Select the link and copy it manually.',
        tone: 'danger',
      });
    }
  };

  const downloadArtifact = async (artifact: Artifact) => {
    const selector = artifact.variant === 'default' ? artifact.kind : `${artifact.kind}:${artifact.variant}`;
    const ext = artifact.mime.split('/')[1]?.replace('+xml', '') || 'bin';
    const filename = `${file.originalName.replace(/\.[^.]+$/, '')}-${artifact.kind}.${ext}`;
    try {
      await downloadVariant(file.id, selector, 'attachment', filename);
    } catch (error) {
      toast.push({
        title: 'Could not create a download link',
        description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
        tone: 'danger',
      });
    }
  };

  const deleteFile = async () => {
    setDeleting(true);
    try {
      await api.deleteFile(file.id);
      await queryClient.invalidateQueries({ queryKey: ['files'] });
      await queryClient.invalidateQueries({ queryKey: queryKeys.usage });
      toast.push({ title: `${file.originalName} deleted`, tone: 'success' });
      navigate('/files');
    } catch (error) {
      toast.push({
        title: 'Could not delete the file',
        description: error instanceof ApiError ? problemMessage(error.problem) : 'Try again.',
        tone: 'danger',
      });
    } finally {
      setDeleting(false);
    }
  };

  const savingsPercent = compressedArtifact
    ? Math.max(0, Math.round((1 - compressedArtifact.sizeBytes / Math.max(1, file.sizeBytes)) * 100))
    : 0;

  return (
    <div className="page">
      <div className={styles.backRow}>
        <Link to="/files" className={styles.backLink}>
          <ArrowLeftIcon size={14} /> Library
        </Link>
      </div>

      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title} title={file.originalName}>
            <bdi>{middleEllipsis(file.originalName, 64)}</bdi>
          </h1>
          <div className={styles.headerMeta}>
            <span data-testid="file-status">
              <StatusBadge status={file.status} />
            </span>
            <span className="muted small">{formatBytes(file.sizeBytes)}</span>
            <span className="muted small">{file.detectedMime}</span>
            <span className="muted small">Uploaded {formatRelative(file.createdAt)}</span>
            {file.processedAt ? <span className="muted small">Processed {formatRelative(file.processedAt)}</span> : null}
          </div>
        </div>
        <div className={styles.actions}>
          <Button
            variant="secondary"
            icon={<DownloadIcon size={14} />}
            onClick={() =>
              void downloadVariant(file.id, 'original', 'attachment', file.originalName).catch(() =>
                toast.push({ title: 'Download failed', tone: 'danger' }),
              )
            }
          >
            Download
          </Button>
          <Popover
            trigger={
              <Button variant="secondary" icon={<LinkIcon size={14} />}>
                Share link
              </Button>
            }
          >
            <h3 className={styles.popoverTitle}>Create a download link</h3>
            <ExpiryPicker
              value={shareExpiry}
              maxSeconds={MAX_SHARE_TTL}
              onChange={(value) => {
                setShareExpiry(value);
                setShare(null);
                setCopied(false);
              }}
            />
            <Button variant="primary" loading={sharing} onClick={() => void createShare()}>
              Create link
            </Button>
            {shareError ? (
              <p role="alert" className="error-text">
                {shareError}
              </p>
            ) : null}
            {share ? (
              <div className={styles.shareResult}>
                <Input
                  readOnly
                  aria-label="Share link"
                  value={
                    share.url.startsWith('http')
                      ? share.url
                      : new URL(share.url, window.location.origin).toString()
                  }
                  onFocus={(event) => event.currentTarget.select()}
                />
                <p className="small muted">Expires {formatRelative(share.expiresAt)}.</p>
                <Button size="sm" variant="secondary" icon={copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />} onClick={() => void copyShare()}>
                  {copied ? 'Copied' : 'Copy link'}
                </Button>
                <p className="small warning-text">
                  Anyone with this link can download the file until it expires.
                </p>
              </div>
            ) : null}
          </Popover>
          <Button
            variant="secondary"
            icon={<SyncIcon size={14} />}
            loading={reprocessing}
            onClick={() => void reprocess()}
          >
            Reprocess
          </Button>
          <Button variant="danger" icon={<TrashIcon size={14} />} onClick={() => setDeleteOpen(true)}>
            Delete
          </Button>
        </div>
      </header>

      {file.status === 'failed' ? (
        <div className={styles.alert} role="alert">
          <div>
            <strong>Processing failed.</strong>{' '}
            <span className="muted">Artifacts that were produced remain downloadable.</span>
          </div>
          {graph?.summary.retryable ? (
            <Button size="sm" variant="secondary" loading={reprocessing} onClick={() => void reprocess()}>
              Retry processing
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className={styles.layout}>
        <Card className={styles.previewCard}>
          <h2 className={styles.sectionTitle}>Preview</h2>
          <div className={styles.preview}>
            {isImage ? (
              compressed.data?.url && original.data?.url ? (
                <CompareSlider
                  originalUrl={original.data.url}
                  compressedUrl={compressed.data.url}
                  alt={file.originalName}
                  savingsPercent={savingsPercent}
                  originalSize={formatBytes(file.sizeBytes)}
                  compressedSize={formatBytes(compressedArtifact?.sizeBytes ?? 0)}
                />
              ) : original.data?.url ? (
                <img src={original.data.url} alt={`Preview of ${file.originalName}`} className={styles.previewImage} referrerPolicy="no-referrer" />
              ) : (
                <div className={styles.previewFallback} role="status">
                  <FileIcon size={28} />
                  <span className="muted">Preparing preview…</span>
                </div>
              )
            ) : previewArtifact ? (
              preview.data?.url ? (
                <img src={preview.data.url} alt={`First page of ${file.originalName}`} className={styles.previewImage} referrerPolicy="no-referrer" />
              ) : (
                <div className={styles.previewFallback} role="status">
                  <FileIcon size={28} />
                  <span className="muted">Preparing preview…</span>
                </div>
              )
            ) : (
              <div className={styles.previewFallback}>
                <FileIcon size={28} />
                <span className="muted">Preview unavailable for this file.</span>
              </div>
            )}
          </div>
        </Card>

        <Card>
          <Tabs.Root defaultValue="pipeline">
            <Tabs.List label="File details">
              <Tabs.Trigger value="pipeline">Pipeline</Tabs.Trigger>
              <Tabs.Trigger value="artifacts">Artifacts</Tabs.Trigger>
              <Tabs.Trigger value="metadata">Metadata</Tabs.Trigger>
              <Tabs.Trigger value="json">JSON</Tabs.Trigger>
            </Tabs.List>

            <Tabs.Content value="pipeline">
              <PipelineGraph file={file} onRetry={() => void reprocess()} />
            </Tabs.Content>

            <Tabs.Content value="artifacts">
              {file.artifacts.length === 0 ? (
                <EmptyState title="No artifacts yet" description="Artifacts appear as processing tasks finish." />
              ) : (
                <div className={styles.tableWrap} role="region" aria-label="Artifacts" tabIndex={0}>
                  <table className={styles.table}>
                    <caption className="visually-hidden">Artifacts for {file.originalName}</caption>
                    <thead>
                      <tr>
                        <th scope="col">Kind</th>
                        <th scope="col">Variant</th>
                        <th scope="col">Type</th>
                        <th scope="col">Size</th>
                        <th scope="col">Dimensions</th>
                        <th scope="col">Download</th>
                      </tr>
                    </thead>
                    <tbody>
                      {file.artifacts.map((artifact) => (
                        <tr key={`${artifact.kind}:${artifact.variant}`}>
                          <td>{artifact.kind}</td>
                          <td>{artifact.variant}</td>
                          <td>{artifact.mime}</td>
                          <td>{formatBytes(artifact.sizeBytes)}</td>
                          <td>{artifact.width ? `${artifact.width}×${artifact.height}` : '—'}</td>
                          <td>
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={<DownloadIcon size={14} />}
                              onClick={() => void downloadArtifact(artifact)}
                            >
                              Download
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Tabs.Content>

            <Tabs.Content value="metadata">
              <dl className={styles.metaGrid}>
                <div>
                  <dt>Original name</dt>
                  <dd>{file.originalName}</dd>
                </div>
                <div>
                  <dt>Detected type</dt>
                  <dd>{file.detectedMime}</dd>
                </div>
                <div>
                  <dt>Declared type</dt>
                  <dd>{file.declaredMime ?? '—'}</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>{formatBytes(file.sizeBytes)}</dd>
                </div>
                <div>
                  <dt>Scan</dt>
                  <dd>{file.scanStatus}</dd>
                </div>
                <div>
                  <dt>SHA-256</dt>
                  <dd className="mono">{file.checksumSha256}</dd>
                </div>
                <div>
                  <dt>Created</dt>
                  <dd>{new Date(file.createdAt).toLocaleString()}</dd>
                </div>
                <div>
                  <dt>Processed</dt>
                  <dd>{file.processedAt ? new Date(file.processedAt).toLocaleString() : '—'}</dd>
                </div>
                {Object.entries(file.metadata).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)}</dd>
                  </div>
                ))}
              </dl>
            </Tabs.Content>

            <Tabs.Content value="json">
              <pre className={styles.json} tabIndex={0} aria-label="File JSON">
                {JSON.stringify(file, null, 2)}
              </pre>
            </Tabs.Content>
          </Tabs.Root>
        </Card>
      </div>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${file.originalName}?`}
        description="The file is hidden immediately and its quota is released. Storage is purged after the retention window."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={deleting} onClick={() => void deleteFile()}>
              Delete file
            </Button>
          </>
        }
      >
        <p className="muted">This cannot be undone from the console.</p>
      </Dialog>
    </div>
  );
}
