import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { FileTile } from '../../design-system/components/ui';
import { Checkbox } from '../../design-system/components/overlays';
import type { FileSummary } from '../../lib/api/types';
import { fileTile, kindLabel } from '../../lib/file-tile';
import { formatBytes, formatRelative, middleEllipsis } from '../../lib/format';
import { SignedImage } from '../../lib/signed-url/SignedImage';
import { StatusBadge } from '../shared/StatusBadge';
import styles from './library.module.css';

export function FileCard({
  file,
  selected,
  onToggleSelect,
  view = 'grid',
}: {
  file: FileSummary;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  view?: 'grid' | 'list';
}) {
  const isImage = file.detectedMime.startsWith('image/');
  const tile = fileTile(file.detectedMime, file.originalName, file.status);
  return (
    <article
      className={clsx(styles.card, view === 'list' && styles.cardList, selected && styles.selected)}
      data-flip-id={file.id}
      data-file-card
    >
      {onToggleSelect ? (
        <div className={styles.select}>
          <Checkbox
            checked={Boolean(selected)}
            onCheckedChange={() => onToggleSelect(file.id)}
            label={`Select ${file.originalName}`}
          />
        </div>
      ) : null}
      <Link
        to={`/files/${file.id}`}
        className={clsx(styles.cardLink, view === 'list' && styles.cardLinkList)}
        aria-label={`${file.originalName}, ${file.status}${file.partial ? ', partial results' : ''}`}
      >
        {view === 'list' ? (
          <FileTile label={tile.label} tone={tile.tone} />
        ) : (
          <span className={styles.thumb}>
            {isImage ? (
              <SignedImage
                fileId={file.id}
                variant="thumbnail:w320"
                initialUrl={file.thumbnailUrl}
                alt=""
                className={styles.thumbImage}
                width={320}
                height={200}
                fallback={<FileTile label={tile.label} tone={tile.tone} />}
              />
            ) : (
              <FileTile label={tile.label} tone={tile.tone} />
            )}
          </span>
        )}
        <span className={styles.info}>
          <span className={styles.name} title={file.originalName}>
            {middleEllipsis(file.originalName, view === 'list' ? 48 : 40)}
          </span>
          <span className={styles.meta}>
            {kindLabel(file.detectedMime)} · {formatBytes(file.sizeBytes)} · {formatRelative(file.createdAt)}
          </span>
          <span className={styles.badgeRow}>
            <StatusBadge status={file.status} />
            {file.partial ? <span className={styles.partial}>partial</span> : null}
          </span>
        </span>
      </Link>
    </article>
  );
}
