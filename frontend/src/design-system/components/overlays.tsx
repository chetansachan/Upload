import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import { CheckIcon, XCircleIcon } from '@primer/octicons-react';
import clsx from 'clsx';
import type { ReactNode } from 'react';
import styles from './overlays.module.css';

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  trigger,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  trigger?: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger> : null}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={styles.overlay} />
        <DialogPrimitive.Content className={styles.content}>
          <div className={styles.header}>
            <DialogPrimitive.Title className={styles.title}>{title}</DialogPrimitive.Title>
            <DialogPrimitive.Description className={description ? styles.description : 'visually-hidden'}>
              {description ?? title}
            </DialogPrimitive.Description>
          </div>
          <DialogPrimitive.Close className={styles.close} aria-label="Close dialog">
            <XCircleIcon size={16} />
          </DialogPrimitive.Close>
          <div className={styles.body}>{children}</div>
          {footer ? <div className={styles.footer}>{footer}</div> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const Tabs = {
  Root: TabsPrimitive.Root,
  List: ({ children, label }: { children: ReactNode; label: string }) => (
    <TabsPrimitive.List className={styles.tabsList} aria-label={label}>
      {children}
    </TabsPrimitive.List>
  ),
  Trigger: ({ value, children }: { value: string; children: ReactNode }) => (
    <TabsPrimitive.Trigger value={value} className={styles.tab}>
      {children}
    </TabsPrimitive.Trigger>
  ),
  Content: ({ value, children }: { value: string; children: ReactNode }) => (
    <TabsPrimitive.Content value={value} className={styles.tabContent}>
      {children}
    </TabsPrimitive.Content>
  ),
};

export function Popover({
  trigger,
  children,
  open,
  onOpenChange,
}: {
  trigger: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content className={styles.popover} sideOffset={8} align="end">
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={250} skipDelayDuration={120}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export function Tooltip({ content, children }: { content: string; children: ReactNode }) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content className={styles.tooltip} sideOffset={6}>
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

export function Checkbox({
  checked,
  onCheckedChange,
  label,
  indeterminate = false,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  indeterminate?: boolean;
  disabled?: boolean;
}) {
  return (
    <span className={styles.checkboxRow}>
      <CheckboxPrimitive.Root
        className={styles.checkbox}
        checked={indeterminate ? 'indeterminate' : checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        aria-label={label}
        disabled={disabled}
      >
        <CheckboxPrimitive.Indicator className={styles.checkboxIndicator}>
          <CheckIcon size={12} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
    </span>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  description?: string;
}) {
  return (
    <div className={styles.switchRow}>
      <div className={styles.switchText}>
        <span className={styles.switchLabel}>{label}</span>
        {description ? <span className={styles.switchDescription}>{description}</span> : null}
      </div>
      <SwitchPrimitive.Root className={styles.switch} checked={checked} onCheckedChange={onCheckedChange}>
        <SwitchPrimitive.Thumb className={styles.switchThumb} />
      </SwitchPrimitive.Root>
    </div>
  );
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean; disabledReason?: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className={styles.segmented} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          className={clsx(styles.segment, value === option.value && styles.segmentActive)}
          onClick={() => onChange(option.value)}
          disabled={option.disabled}
          title={option.disabledReason}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
