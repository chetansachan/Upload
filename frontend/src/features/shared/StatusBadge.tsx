import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  ShieldXIcon,
  SkipIcon,
  StopIcon,
  SyncIcon,
  XCircleIcon,
} from '@primer/octicons-react';
import type { ReactNode } from 'react';
import { Chip, type ChipTone } from '../../design-system/components/ui';
import ui from '../../design-system/components/ui.module.css';

export type AnyStatus =
  | 'pending'
  | 'processing'
  | 'retrying'
  | 'done'
  | 'failed'
  | 'canceled'
  | 'cancelled'
  | 'skipped'
  | 'rejected'
  | 'deleted';

interface StatusMeta {
  label: string;
  tone: ChipTone;
  icon: (props: { size?: number; className?: string }) => ReactNode;
  spin?: boolean;
}

const META: Record<string, StatusMeta> = {
  pending: { label: 'Queued', tone: 'run', icon: ClockIcon },
  processing: { label: 'Processing', tone: 'run', icon: SyncIcon, spin: true },
  retrying: { label: 'Retrying', tone: 'run', icon: SyncIcon, spin: true },
  done: { label: 'Ready', tone: 'ok', icon: CheckIcon },
  failed: { label: 'Needs attention', tone: 'bad', icon: XCircleIcon },
  canceled: { label: 'Canceled', tone: 'muted', icon: StopIcon },
  cancelled: { label: 'Canceled', tone: 'muted', icon: StopIcon },
  skipped: { label: 'Skipped', tone: 'muted', icon: SkipIcon },
  rejected: { label: 'Rejected', tone: 'bad', icon: ShieldXIcon },
  deleted: { label: 'Deleted', tone: 'muted', icon: StopIcon },
  error: { label: 'Failed', tone: 'bad', icon: AlertIcon },
  infected: { label: 'Infected', tone: 'bad', icon: ShieldXIcon },
};

export function StatusBadge({
  status,
  attempts,
  maxAttempts,
  label,
}: {
  status: AnyStatus | string;
  attempts?: number;
  maxAttempts?: number;
  label?: string;
}) {
  const meta: StatusMeta = META[status] ?? { label: status, tone: 'muted', icon: ClockIcon };
  const Icon = meta.icon;
  const text =
    label ??
    (status === 'retrying' && attempts !== undefined && maxAttempts !== undefined
      ? `Retrying (${attempts} of ${maxAttempts})`
      : meta.label);

  return (
    <Chip tone={meta.tone}>
      <span aria-hidden="true" className={meta.spin ? ui.spinner : undefined}>
        <Icon size={12} />
      </span>
      {text}
    </Chip>
  );
}
