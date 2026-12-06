import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Usage } from '../../lib/api/types';
import { formatBytes } from '../../lib/format';
import styles from './quota.module.css';

export function QuotaMeter({ usage, compact = false }: { usage: Usage; compact?: boolean }) {
  const percent = usage.quotaBytes > 0 ? Math.min(100, (usage.usedBytes / usage.quotaBytes) * 100) : 0;
  const reservedPercent =
    usage.quotaBytes > 0 ? Math.min(100 - percent, (usage.reservedBytes / usage.quotaBytes) * 100) : 0;
  const tone = percent >= 95 ? 'danger' : percent >= 80 ? 'warning' : 'ok';
  const [announcement, setAnnouncement] = useState('');
  const previousTone = useRef(tone);

  useEffect(() => {
    if (previousTone.current === tone) return;
    previousTone.current = tone;
    setAnnouncement(
      tone === 'danger'
        ? 'Storage is almost full.'
        : tone === 'warning'
          ? 'Storage is over 80 percent used.'
          : 'Storage usage is back below the warning threshold.',
    );
  }, [tone]);

  return (
    <div className={clsx(styles.root, compact && styles.compact)}>
      <div className={styles.head}>
        <span className={styles.label}>Storage</span>
        <span className={styles.value}>{Math.round(percent)}% used</span>
      </div>
      <div
        className={styles.track}
        role="progressbar"
        aria-label="Storage quota"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        aria-valuetext={`${Math.round(percent)}% used, ${formatBytes(usage.remainingBytes)} left`}
      >
        <div className={clsx(styles.used, styles[tone])} style={{ width: `${percent}%` }} />
        <div className={styles.reserved} style={{ left: `${percent}%`, width: `${reservedPercent}%` }} />
      </div>
      {!compact ? (
        <p className={styles.details}>
          {formatBytes(usage.usedBytes)} of {formatBytes(usage.quotaBytes)} used ·{' '}
          {formatBytes(usage.remainingBytes)} left
          {usage.reservedBytes > 0 ? ` · ${formatBytes(usage.reservedBytes)} reserved` : ''}
        </p>
      ) : null}
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
    </div>
  );
}
