import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { XCircleIcon } from '@primer/octicons-react';
import styles from './toast.module.css';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  durationMs?: number;
}

interface Toast extends ToastInput {
  id: string;
}

interface ToastContextValue {
  push(input: ToastInput): string;
  dismiss(id: string): void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `toast-${Date.now()}-${Math.random()}`;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const schedule = useCallback(
    (toast: Toast) => {
      const duration = toast.durationMs ?? (toast.tone === 'danger' ? 8000 : 5000);
      const timer = setTimeout(() => dismiss(toast.id), duration);
      timers.current.set(toast.id, timer);
    },
    [dismiss],
  );

  const push = useCallback(
    (input: ToastInput) => {
      const toast: Toast = { ...input, id: newId(), tone: input.tone ?? 'info' };
      setToasts((current) => [...current.slice(-3), toast]);
      schedule(toast);
      return toast.id;
    },
    [schedule],
  );

  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
    },
    [],
  );

  const value = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <section className={styles.viewport} aria-label="Notifications">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'danger' ? 'alert' : 'status'}
            className={clsx(styles.toast, styles[toast.tone ?? 'info'])}
            onMouseEnter={() => {
              const timer = timers.current.get(toast.id);
              if (timer) clearTimeout(timer);
            }}
            onMouseLeave={() => schedule(toast)}
            onFocus={() => {
              const timer = timers.current.get(toast.id);
              if (timer) clearTimeout(timer);
            }}
            onBlur={() => schedule(toast)}
          >
            <div className={styles.content}>
              <p className={styles.title}>{toast.title}</p>
              {toast.description ? <p className={styles.description}>{toast.description}</p> : null}
            </div>
            <button
              type="button"
              className={styles.dismiss}
              onClick={() => dismiss(toast.id)}
              aria-label={`Dismiss notification: ${toast.title}`}
            >
              <XCircleIcon size={14} />
            </button>
          </div>
        ))}
      </section>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
