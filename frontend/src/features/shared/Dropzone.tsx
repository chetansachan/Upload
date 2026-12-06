import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { UploadIcon } from '@primer/octicons-react';
import { ACCEPT_ATTRIBUTE, MAX_FILE_BYTES } from '../../lib/uploads/limits';
import { formatBytes } from '../../lib/format';
import { spawnRipple } from '../../motion/primitives';
import styles from './dropzone.module.css';

export interface DropzoneProps {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  disabledReason?: string;
  maxBytes?: number;
  compact?: boolean;
  wholeWindow?: boolean;
  title?: string;
}

export function Dropzone({
  onFiles,
  disabled = false,
  disabledReason,
  maxBytes = MAX_FILE_BYTES,
  compact = false,
  wholeWindow = false,
  title,
}: DropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dragDepth = useRef(0);
  const zoneRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const acceptFiles = useCallback(
    (files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      setError(null);
      onFiles(Array.from(files));
    },
    [onFiles],
  );

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');

  useEffect(() => {
    if (!wholeWindow || disabled) return;

    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (zoneRef.current) spawnRipple({ x: event.clientX, y: event.clientY, container: zoneRef.current });
      acceptFiles(event.dataTransfer?.files ?? null);
    };

    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [acceptFiles, disabled, wholeWindow]);

  return (
    <div
      ref={zoneRef}
      className={clsx(
        styles.zone,
        compact && styles.compact,
        dragging && styles.dragging,
        invalid && styles.invalid,
        disabled && styles.disabled,
      )}
      onDragEnter={(event) => {
        if (disabled) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (disabled) return;
        event.preventDefault();
      }}
      onDragLeave={(event) => {
        event.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(event) => {
        if (disabled) return;
        event.preventDefault();
        event.stopPropagation();
        dragDepth.current = 0;
        setDragging(false);
        if (zoneRef.current) spawnRipple({ x: event.clientX, y: event.clientY, container: zoneRef.current });
        const dropped = event.dataTransfer?.files;
        if (!dropped || dropped.length === 0) {
          setInvalid(true);
          setError('That does not look like a file. Try choosing a file instead.');
          return;
        }
        acceptFiles(dropped);
      }}
      aria-disabled={disabled || undefined}
    >
      <label className={styles.label}>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          className="visually-hidden"
          disabled={disabled}
          aria-label="Choose files to upload"
          onChange={(event) => {
            acceptFiles(event.target.files);
            event.target.value = '';
          }}
        />
        <span className={styles.icon} aria-hidden="true">
          <UploadIcon size={compact ? 20 : 44} />
        </span>
        <span className={styles.title}>{title ?? (dragging ? 'Release to upload' : 'Drop files here')}</span>
        {!compact ? (
          <>
            <span className={styles.hint}>or drag and drop</span>
            <span className={styles.cta}>Choose files</span>
            <span className={styles.note}>Images and PDFs · up to {formatBytes(maxBytes)} each</span>
          </>
        ) : null}
      </label>
      {disabled && disabledReason ? (
        <p className={styles.disabledReason} role="status">
          {disabledReason}
        </p>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
