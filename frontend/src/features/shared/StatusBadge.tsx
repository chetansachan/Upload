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
import clsx from 'clsx';
import type { ReactNode } from 'react';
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
  tone: 'muted' | 'info' | 'success' | 'danger' | 'warning';
  icon: (props: { size?: number; className?: string }) => ReactNode;
  spin?: boolean;
}

const META: Record<string, StatusMeta> = {
  pending: { label: 'Queued', tone: 'muted', icon: ClockIcon },
  processing: { label: 'Processing', tone: 'info', icon: SyncIcon, spin: true },
  retrying: { label: 'Retrying', tone: 'warning', icon: SyncIcon, spin: true },
  done: { label: 'Done', tone: 'success', icon: CheckIcon },
  failed: { label: 'Failed', tone: 'danger', icon: XCircleIcon },
  canceled: { label: 'Canceled', tone: 'muted', icon: StopIcon },
  cancelled: { label: 'Canceled', tone: 'muted', icon: StopIcon },
  skipped: { label: 'Skipped', tone: 'muted', icon: SkipIcon },
  rejected: { label: 'Rejected', tone: 'danger', icon: ShieldXIcon },
  deleted: { label: 'Deleted', tone: 'muted', icon: StopIcon },
  error: { label: 'Failed', tone: 'danger', icon: AlertIcon },
  infected: { label: 'Infected', tone: 'danger', icon: ShieldXIcon },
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
    <span className={clsx(ui.badge, ui[`badge${meta.tone[0]?.toUpperCase()}${meta.tone.slice(1)}`])}>
      <span aria-hidden="true" className={meta.spin ? ui.spinner : undefined}>
        <Icon size={12} />
      </span>
      {text}
    </span>
  );
}
