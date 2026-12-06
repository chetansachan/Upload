import { useEffect, useRef, useState } from 'react';
import { CheckIcon, ClockIcon, SkipIcon, StopIcon, SyncIcon, XCircleIcon } from '@primer/octicons-react';
import clsx from 'clsx';
import { gsap, useGSAP } from '../../motion/gsap';
import { useReducedMotion } from '../../motion/primitives';
import { dur, ease } from '../../motion/tokens';
import { formatCountdown } from '../../lib/format';
import { serverClock } from '../../lib/format/clock';
import { Button, Chip, type ChipTone } from '../../design-system/components/ui';
import type { PipelineNode as PipelineNodeData } from '../../lib/pipeline/buildPipelineGraph';
import styles from './pipeline.module.css';

const ICONS = {
  pending: ClockIcon,
  processing: SyncIcon,
  retrying: SyncIcon,
  done: CheckIcon,
  failed: XCircleIcon,
  skipped: SkipIcon,
  canceled: StopIcon,
} as const;

const STATUS_TEXT: Record<PipelineNodeData['status'], string> = {
  pending: 'Queued',
  processing: 'Processing',
  retrying: 'Retrying',
  done: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
  canceled: 'Canceled',
};

const STATUS_TONE: Record<PipelineNodeData['status'], ChipTone> = {
  pending: 'muted',
  processing: 'run',
  retrying: 'run',
  done: 'ok',
  failed: 'bad',
  skipped: 'muted',
  canceled: 'muted',
};

function useCountdown(nextRetryAt: string | null | undefined): number | null {
  const compute = () =>
    nextRetryAt ? Math.max(0, Math.ceil((Date.parse(nextRetryAt) - serverClock.now()) / 1000)) : null;
  const [remaining, setRemaining] = useState<number | null>(compute);

  useEffect(() => {
    setRemaining(compute());
    if (!nextRetryAt) return;
    const timer = setInterval(() => setRemaining(compute()), 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextRetryAt]);

  return remaining;
}

export function PipelineNode({
  node,
  onRetry,
}: {
  node: PipelineNodeData;
  onRetry?: () => void;
}) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLLIElement>(null);
  const remaining = useCountdown(node.nextRetryAt);
  const Icon = ICONS[node.status];

  useGSAP(
    () => {
      const element = ref.current;
      if (!element) return;
      element.dataset.motion = 'done';
      if (reduced) return;
      if (node.status === 'done') {
        const check = element.querySelector('[data-check]');
        if (check) {
          gsap.fromTo(
            check,
            { drawSVG: '0%' } as gsap.TweenVars,
            {
              drawSVG: '100%',
              duration: dur.base,
              ease: ease.standard,
            } as gsap.TweenVars,
          );
        }
        const ring = element.querySelector('[data-ring]');
        if (ring) {
          gsap.fromTo(
            ring,
            { scale: 1 },
            { scale: 1.06, duration: dur.fast, yoyo: true, repeat: 1, ease: ease.pop, transformOrigin: 'center' },
          );
        }
      }
    },
    { scope: ref, dependencies: [node.status, reduced] },
  );

  return (
    <li ref={ref} className={clsx(styles.node, styles[node.status])} data-status={node.status} data-motion="done">
      <div className={styles.ring} data-ring aria-hidden="true">
        {node.status === 'processing' || node.status === 'retrying' ? <span className={styles.sweep} /> : null}
        {node.status === 'done' ? (
          <svg viewBox="0 0 24 24" className={styles.check} focusable="false">
            <path data-check d="M5 12.5l4.5 4.5L19 7" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <Icon size={16} />
        )}
      </div>
      <div className={styles.body}>
        <span className={styles.title}>{node.label}</span>
        <Chip tone={STATUS_TONE[node.status]} className={styles.statusChip}>
          {STATUS_TEXT[node.status]}
        </Chip>
        {node.attempts > 0 && node.status !== 'done' ? (
          <span className={styles.attempts}>
            Attempt {node.attempts} of {node.maxAttempts}
          </span>
        ) : null}
        {node.status === 'retrying' && remaining !== null ? (
          <span className={styles.countdown}>Retrying in {formatCountdown(remaining)}</span>
        ) : null}
        {node.errorCode ? <code className={styles.errorCode}>{node.errorCode}</code> : null}
        {node.errorMessage ? <span className={styles.errorMessage}>{node.errorMessage}</span> : null}
        {node.status === 'failed' && node.retryable && onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Retry processing
          </Button>
        ) : null}
      </div>
    </li>
  );
}
