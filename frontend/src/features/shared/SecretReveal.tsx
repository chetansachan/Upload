import { useState } from 'react';
import { CheckIcon, CopyIcon, EyeClosedIcon, EyeIcon } from '@primer/octicons-react';
import { Button } from '../../design-system/components/ui';
import styles from './secret.module.css';

export function SecretReveal({
  secret,
  onConfirm,
  confirmLabel = "I've stored it",
}: {
  secret: string;
  onConfirm?: () => void;
  confirmLabel?: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setError(null);
    } catch {
      setError('Copy failed. Select the value and copy it manually.');
    }
  };

  return (
    <div className={styles.root}>
      <p className={styles.warning} role="note">
        This secret is shown once. Store it somewhere safe before closing this dialog.
      </p>
      <div className={styles.valueRow}>
        <code className={styles.value} aria-live="polite">
          {revealed ? secret : '••••••••••••••••••••••••'}
        </code>
        <Button
          size="sm"
          variant="ghost"
          icon={revealed ? <EyeClosedIcon size={14} /> : <EyeIcon size={14} />}
          onClick={() => setRevealed((current) => !current)}
        >
          {revealed ? 'Hide' : 'Reveal'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
          onClick={() => void copy()}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {onConfirm ? (
        <Button
          variant="primary"
          disabled={confirmed}
          onClick={() => {
            setConfirmed(true);
            onConfirm();
          }}
        >
          {confirmed ? 'Confirmed' : confirmLabel}
        </Button>
      ) : null}
    </div>
  );
}
