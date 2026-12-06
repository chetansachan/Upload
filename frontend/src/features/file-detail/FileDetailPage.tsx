import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  FileIcon,
  KebabHorizontalIcon,
  LinkIcon,
  SyncIcon,
  TrashIcon,
} from '@primer/octicons-react';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  IconButton,
  Input,
  Segmented,
  Skeleton,
  type SegmentedOption,
} from '../../design-system/components/ui';
import { Dialog, Popover, Tabs } from '../../design-system/components/overlays';
import { useToast } from '../../design-system/components/toast';
import { ApiError, api } from '../../lib/api/client';
import type { Artifact, DownloadUrl, FileDetail } from '../../lib/api/types';
import { problemMessage } from '../../lib/api/problem';
import { useFileQuery } from '../../lib/query/files';
import { queryKeys } from '../../lib/query/keys';
import { useSignedUrl, downloadVariant } from '../../lib/signed-url/useSignedUrl';
import { formatBytes, formatRelative, middleEllipsis } from '../../lib/format';
import { statusChip } from '../../lib/file-status';
import { buildPipelineGraph } from '../../lib/pipeline/buildPipelineGraph';
import { ExpiryPicker, expirySeconds } from '../shared/ExpiryPicker';
import { PipelineGraph } from './PipelineGraph';
import { CompareSlider } from './CompareSlider';
import styles from './detail.module.css';

const MAX_SHARE_TTL = 3600;
const DEFAULT_SHARE_TTL = 300;

type View = 'compare' | 'original' | 'compressed';

const absoluteUrl = (url: string) => (url.startsWith('http') ? url : new URL(url, window.location.origin).toString());

const numberFrom = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(parsed) ? parsed : 0;
};

interface VersionCard {
  key: string;
  label: string;
  meta: string;
  artifact: Artifact;
  tone: 'image' | 'sand';
}

function buildVersions(file: FileDetail): VersionCard[] {
  const find = (kind: string, variant?: string) =>
    file.artifacts.find((artifact) => artifact.kind === kind && (variant === undefined || artifact.variant === variant));

  const cards: VersionCard[] = [];
  const thumbnails: Array<[string, string]> = [
    ['w128', 'Small'],
    ['w320', 'Medium'],
    ['w640', 'Large'],
  ];

  for (const [variant, label] of thumbnails) {
    const artifact = find('thumbnail', variant);
    if (!artifact) continue;
    const width = artifact.width ?? numberFrom(variant.replace('w', ''));
    cards.push({
      key: artifact.variant + artifact.kind,
      label: `${label} ${width} px`,
      meta: formatBytes(artifact.sizeBytes),
      artifact,
      tone: 'image',
    });
  }

  const compressed = find('compressed');
  if (compressed) {
    cards.push({
      key: 'compressed',
      label: 'Compressed',
      meta: formatBytes(compressed.sizeBytes),
      artifact: compressed,
      tone: 'sand',
    });
  }

  const preview = find('preview');
  if (preview) {
    cards.push({
      key: 'preview',
      label: 'First page',
      meta: formatBytes(preview.sizeBytes),
      artifact: preview,
      tone: 'image',
    });
  }

  const text = find('text');
  if (text) {
    cards.push({
      key: 'text',
      label: 'Extracted text',
      meta: formatBytes(text.sizeBytes),
      artifact: text,
      tone: 'sand',
    });
  }

  return cards;
}

interface SummaryRow {
  title: string;
  detail: string;
  done: boolean;
}

function buildSummary(file: FileDetail): SummaryRow[] {
  const rows: SummaryRow[] = [];
  const scan = file.scanStatus;
  rows.push({
    title: 'Checked for viruses',
    detail:
      scan === 'clean'
        ? 'Clean'
        : scan === 'infected'
          ? 'Threat found — download blocked'
          : scan === 'skipped'
            ? 'Not scanned'
            : scan === 'error'
              ? 'Check failed'
              : 'Checking…',
    done: scan !== 'pending',
  });

  const width = numberFrom(file.metadata.width);
  const height = numberFrom(file.metadata.height);
  const pages = numberFrom(file.metadata.pages ?? file.metadata.pageCount);

  if (width > 0 && height > 0) {
    rows.push({ title: 'Read the image', detail: `${width} × ${height} px`, done: true });
  } else if (pages > 0) {
    rows.push({ title: 'Read the PDF', detail: `${pages} page${pages === 1 ? '' : 's'}`, done: true });
  }

  const thumbnails = file.artifacts.filter((artifact) => artifact.kind === 'thumbnail');
  const compressed = file.artifacts.find((artifact) => artifact.kind === 'compressed');
  if (thumbnails.length > 0 || compressed) {
    const widths = thumbnails
      .map((artifact) => artifact.width ?? numberFrom(artifact.variant.replace('w', '')))
      .filter((value) => value > 0);
    const title =
      thumbnails.length > 0
        ? `Made ${thumbnails.length} thumbnail${thumbnails.length === 1 ? '' : 's'}${compressed ? ' and a smaller copy' : ''}`
        : 'Made a smaller copy';
    const detail = [
      widths.length > 0 ? `${widths.join(', ')} px` : null,
      compressed ? `${formatBytes(compressed.sizeBytes)} instead of ${formatBytes(file.sizeBytes)}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    rows.push({ title, detail, done: true });
  }

  if (file.artifacts.some((artifact) => artifact.kind === 'preview')) {
    rows.push({ title: 'Rendered the first page', detail: 'WebP preview', done: true });
  }
  if (file.artifacts.some((artifact) => artifact.kind === 'text')) {
    rows.push({ title: 'Extracted the text', detail: 'Plain-text copy', done: true });
  }

  return rows;
}

function useShareLink(fileId: string) {
  const toast = useToast();
  const [share, setShare] = useState<DownloadUrl | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [copied, setCopied] = useState(false);

  const create = async (ttlSeconds: number) => {
    setSharing(true);
    setError(null);
    try {
      const response = await api.downloadUrl(fileId, 'original', ttlSeconds);
      setShare(response);
      setCopied(false);
      return response;
    } catch (cause) {
      setError(cause instanceof ApiError ? problemMessage(cause.problem) : 'Could not create a link.');
      setShare(null);
      return null;
    } finally {
      setSharing(false);
    }
  };

  const copy = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(absoluteUrl(share.url));
      setCopied(true);
      toast.push({
        title: 'Link copied',
        description: `Expires ${formatRelative(share.expiresAt)}.`,
        tone: 'success',
      });
    } catch {
      toast.push({ title: 'Copy failed', description: 'Select the link and copy it manually.', tone: 'danger' });
    }
  };

  const reset = () => {
    setShare(null);
    setCopied(false);
  };

  return { share, error, sharing, copied, create, copy, reset };
}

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
  const headerShare = useShareLink(id ?? '');
  const cardShare = useShareLink(id ?? '');
  const [shareExpiry, setShareExpiry] = useState(String(DEFAULT_SHARE_TTL));
  const [view, setView] = useState<View>('compare');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  const graph = useMemo(() => (file ? buildPipelineGraph(file) : null), [file]);
  const versions = useMemo(() => (file ? buildVersions(file) : []), [file]);
  const summary = useMemo(() => (file ? buildSummary(file) : []), [file]);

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
        <Skeleton height={440} />
      </div>
    );
  }

  if (fileQuery.isError || !file) {
    return (
      <div className="page">
        <Card>
          <p role="alert" className="error-text">
            Could not load this file. {fileQuery.error instanceof Error ? fileQuery.error.message : ''}
          </p>
          <div className={styles.errorActions}>
            <Button onClick={() => void fileQuery.refetch()}>Retry</Button>
            <Link to="/files">Back to files</Link>
          </div>
        </Card>
      </div>
    );
  }

  const chip = statusChip(file.status);
  const canCompare = isImage && Boolean(original.data?.url) && Boolean(compressed.data?.url);
  const views: Array<SegmentedOption<View>> = [];
  if (canCompare) views.push({ value: 'compare', label: 'Compare' });
  views.push({ value: 'original', label: 'Original' });
  if (isImage && compressedArtifact) views.push({ value: 'compressed', label: 'Compressed' });
  const activeView: View = views.some((option) => option.value === view) ? view : (views[0]?.value ?? 'original');

  const savingsPercent = compressedArtifact
    ? Math.max(0, Math.round((1 - compressedArtifact.sizeBytes / Math.max(1, file.sizeBytes)) * 100))
    : 0;

  const download = (selector: string, filename: string) => {
    void downloadVariant(file.id, selector, 'attachment', filename).catch(() =>
      toast.push({ title: 'Download failed', tone: 'danger' }),
    );
  };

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

  const renderStage = () => {
    if (activeView === 'compare' && canCompare && original.data?.url && compressed.data?.url) {
      return (
        <CompareSlider
          originalUrl={original.data.url}
          compressedUrl={compressed.data.url}
          alt={file.originalName}
          savingsPercent={savingsPercent}
          originalSize={formatBytes(file.sizeBytes)}
          compressedSize={formatBytes(compressedArtifact?.sizeBytes ?? 0)}
        />
      );
    }

    const url =
      activeView === 'compressed' ? compressed.data?.url : (original.data?.url ?? preview.data?.url);

    if (url) {
      return (
        <div className={styles.stage}>
          <img
            src={url}
            alt={`Preview of ${file.originalName}`}
            className={styles.previewImage}
            referrerPolicy="no-referrer"
          />
        </div>
      );
    }

    return (
      <div className={styles.stage} role="status">
        <div className={styles.previewFallback}>
          <FileIcon size={28} aria-hidden="true" />
          <span>{previewArtifact || isImage ? 'Preparing preview…' : 'Preview unavailable for this file.'}</span>
        </div>
      </div>
    );
  };

  const previewCaption =
    activeView === 'compare'
      ? null
      : `${formatBytes(file.sizeBytes)} · ${file.detectedMime} · uploaded ${formatRelative(file.createdAt)}`;

  return (
    <div className={`page ${styles.root}`}>
      <div className={styles.backRow}>
        <Link to="/files" className={styles.backLink}>
          <ArrowLeftIcon size={14} aria-hidden="true" /> All files
        </Link>
      </div>

      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h1 className={styles.title} title={file.originalName}>
            <bdi>{middleEllipsis(file.originalName, 64)}</bdi>
          </h1>
          <span data-testid="file-status">
            <Chip tone={chip.tone}>{chip.label}</Chip>
          </span>
        </div>
        <div className={styles.actions}>
          <Popover
            trigger={
              <Button icon={<LinkIcon size={16} />}>Share link</Button>
            }
          >
            <h3 className={styles.popoverTitle}>Create a download link</h3>
            <ExpiryPicker
              value={shareExpiry}
              maxSeconds={MAX_SHARE_TTL}
              onChange={(value) => {
                setShareExpiry(value);
                headerShare.reset();
              }}
            />
            <Button
              variant="primary"
              loading={headerShare.sharing}
              onClick={() => void headerShare.create(expirySeconds(shareExpiry))}
            >
              Create link
            </Button>
            {headerShare.error ? (
              <p role="alert" className="error-text">
                {headerShare.error}
              </p>
            ) : null}
            {headerShare.share ? (
              <div className={styles.shareResult}>
                <Input
                  readOnly
                  aria-label="Share link"
                  value={absoluteUrl(headerShare.share.url)}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <p className="small muted">Expires {formatRelative(headerShare.share.expiresAt)}.</p>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={headerShare.copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  onClick={() => void headerShare.copy()}
                >
                  {headerShare.copied ? 'Copied' : 'Copy link'}
                </Button>
                <p className="small warning-text">
                  Anyone with this link can download the file until it expires.
                </p>
              </div>
            ) : null}
          </Popover>

          <Button
            variant="primary"
            icon={<DownloadIcon size={16} />}
            onClick={() => download('original', file.originalName)}
          >
            Download
          </Button>

          <Popover
            trigger={
              <IconButton label="More actions">
                <KebabHorizontalIcon size={16} />
              </IconButton>
            }
          >
            <div className="stack-sm">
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
          </Popover>
        </div>
      </header>

      {file.status === 'failed' ? (
        <div className={styles.alert} role="alert">
          <div>
            <strong>Processing failed.</strong>{' '}
            <span>Artifacts that were produced remain downloadable.</span>
          </div>
          {graph?.summary.retryable ? (
            <Button size="sm" variant="secondary" loading={reprocessing} onClick={() => void reprocess()}>
              Retry processing
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className={styles.layout}>
        <Card className={styles.mainCard}>
          {views.length > 1 ? (
            <Segmented options={views} value={activeView} onChange={setView} label="Preview mode" />
          ) : null}

          {renderStage()}

          {previewCaption ? <p className={styles.caption}>{previewCaption}</p> : null}

          <div className={styles.versionsBlock}>
            <h2 className={styles.versionsTitle}>Versions</h2>
            {versions.length === 0 ? (
              <p className="small muted">No versions yet. They appear as processing finishes.</p>
            ) : (
              <ul className={styles.versions}>
                {versions.map((version) => (
                  <li key={version.key} className={styles.version}>
                    <span
                      className={`${styles.versionThumb} ${version.tone === 'image' ? styles.versionThumbImage : ''}`}
                      aria-hidden="true"
                    >
                      {version.label.split(' ')[0]}
                    </span>
                    <span className={styles.versionLabel}>{version.label}</span>
                    <span className={styles.versionMeta}>{version.meta}</span>
                    <button
                      type="button"
                      className={styles.versionLink}
                      onClick={() => void downloadArtifact(version.artifact)}
                    >
                      Download
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className={styles.side}>
          <Card>
            <h2 className={`card-title ${styles.sideTitle}`}>What we did</h2>
            <ul className={styles.didList}>
              {summary.map((row) => (
                <li key={row.title} className={styles.didRow}>
                  <span className={`${styles.check} ${row.done ? '' : styles.checkPending}`} aria-hidden="true">
                    <CheckIcon size={14} />
                  </span>
                  <span className={styles.didText}>
                    <span className={styles.didTitle}>{row.title}</span>
                    <span className={styles.didDetail}>{row.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <h2 className={`card-title ${styles.sideTitle}`}>Share</h2>
            <p className={styles.shareText}>Links work for 5 minutes by default.</p>
            <Button
              fullWidth
              loading={cardShare.sharing}
              onClick={() => void cardShare.create(DEFAULT_SHARE_TTL)}
            >
              Create share link
            </Button>
            {cardShare.error ? (
              <p role="alert" className="error-text">
                {cardShare.error}
              </p>
            ) : null}
            {cardShare.share ? (
              <div className={styles.shareResult}>
                <Input
                  readOnly
                  aria-label="Share link"
                  value={absoluteUrl(cardShare.share.url)}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <p className="small muted">Expires {formatRelative(cardShare.share.expiresAt)}.</p>
                <Button
                  size="sm"
                  icon={cardShare.copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  onClick={() => void cardShare.copy()}
                >
                  {cardShare.copied ? 'Copied' : 'Copy link'}
                </Button>
                <p className="small warning-text">Anyone with this link can download the file until it expires.</p>
              </div>
            ) : null}
            <a href="#developer-details" className={styles.devLink}>
              Developer details (JSON, pipeline)
            </a>
          </Card>
        </div>
      </div>

      <Card id="developer-details" className={styles.devCard}>
        <h2 className="card-title">Developer details</h2>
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
