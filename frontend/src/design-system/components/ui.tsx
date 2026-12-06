import {
  forwardRef,
  useId,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import clsx from 'clsx';
import { SyncIcon } from '@primer/octicons-react';
import styles from './ui.module.css';
import { useProgressTween, useReducedMotion } from '../../motion/primitives';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
  fullWidth?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, icon, fullWidth, children, className, disabled, ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type={rest.type ?? 'button'}
      className={clsx(
        styles.button,
        styles[variant],
        size === 'sm' && styles.sm,
        fullWidth && styles.fullWidth,
        className,
      )}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading ? (
        <span className={styles.spinner} aria-hidden="true">
          <SyncIcon size={14} />
        </span>
      ) : (
        icon
      )}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = 'ghost', size = 'md', className, children, ...rest },
  ref,
) {
  return (
    <button
      {...rest}
      ref={ref}
      type={rest.type ?? 'button'}
      aria-label={label}
      title={rest.title ?? label}
      className={clsx(styles.button, styles[variant], styles.iconButton, size === 'sm' && styles.sm, className)}
    >
      {children}
    </button>
  );
});

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, leadingIcon, className, id, ...rest },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  return (
    <div className={styles.field}>
      {label ? (
        <label className={styles.label} htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <div className={styles.inputWrap}>
        {leadingIcon ? (
          <span className={styles.inputIcon} aria-hidden="true">
            {leadingIcon}
          </span>
        ) : null}
        <input
          {...rest}
          ref={ref}
          id={inputId}
          className={clsx(styles.input, leadingIcon && styles.hasIcon, error && styles.inputError, className)}
          aria-invalid={error ? true : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        />
      </div>
      {hint ? (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={styles.fieldError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, hint, className, id, children, ...rest },
  ref,
) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={styles.field}>
      {label ? (
        <label className={styles.label} htmlFor={selectId}>
          {label}
        </label>
      ) : null}
      <select {...rest} ref={ref} id={selectId} className={clsx(styles.input, styles.select, className)}>
        {children}
      </select>
      {hint ? (
        <p className={styles.hint} id={`${selectId}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export function Card({
  children,
  className,
  as: Component = 'section',
  ...rest
}: HTMLAttributes<HTMLElement> & {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'article' | 'div';
}) {
  return (
    <Component className={clsx(styles.card, className)} {...rest}>
      {children}
    </Component>
  );
}

export type BadgeTone = 'muted' | 'info' | 'success' | 'danger' | 'warning';

export function Badge({
  tone = 'muted',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={clsx(styles.badge, styles[`badge${tone[0]?.toUpperCase()}${tone.slice(1)}`], className)}>{children}</span>;
}

export type ChipTone = 'ok' | 'run' | 'bad' | 'muted';

/** Status pill from the console spec: filled, 99px radius, 13px semibold. */
export function Chip({
  tone = 'muted',
  children,
  className,
}: {
  tone?: ChipTone;
  children: ReactNode;
  className?: string;
}) {
  return <span className={clsx('chip', `chip-${tone}`, className)}>{children}</span>;
}

export type TileTone = 'image' | 'mint' | 'pdf' | 'bad' | 'sand';

/** 48px file tile: extension label on a tinted rounded square. */
export function FileTile({
  label,
  tone = 'sand',
  className,
}: {
  label: string;
  tone?: TileTone;
  className?: string;
}) {
  return (
    <span className={clsx('tile', `tile-${tone}`, className)} aria-hidden="true">
      {label}
    </span>
  );
}

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={clsx(styles.segmented, className)} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={clsx(styles.segment, option.value === value && styles.segmentOn)}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Spinner({ size = 14 }: { size?: number }) {  return (
    <span className={styles.spinner} aria-hidden="true">
      <SyncIcon size={size} />
    </span>
  );
}

export function Skeleton({
  width = '100%',
  height = 12,
  className,
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
}) {
  return <span className={clsx(styles.skeleton, className)} style={{ width, height }} aria-hidden="true" />;
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className={styles.empty}>
      {icon ? <div aria-hidden="true">{icon}</div> : null}
      <div className={styles.emptyText}>
        <h2>{title}</h2>
        {description ? <p className="muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export interface ProgressBarProps {
  value: number;
  label: string;
  className?: string;
}

export function ProgressBar({ value, label, className }: ProgressBarProps) {
  const reduced = useReducedMotion();
  const fillRef = useProgressTween(Math.max(0, Math.min(1, value)), reduced);
  const percent = Math.round(Math.max(0, Math.min(1, value)) * 20) * 5;
  return (
    <div
      className={clsx(styles.progress, className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%`}
      data-motion={reduced ? 'done' : undefined}
    >
      <div ref={fillRef} className={styles.progressFill} />
    </div>
  );
}
