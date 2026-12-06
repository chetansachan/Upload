import { useEffect, useRef, useState } from 'react';
import { gsap, useGSAP } from './gsap';
import { dur, ease } from './tokens';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  if (typeof document !== 'undefined' && document.documentElement.dataset.reduceMotion === 'true') {
    return true;
  }
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(prefersReducedMotion());
    query.addEventListener?.('change', update);
    return () => query.removeEventListener?.('change', update);
  }, []);

  return reduced;
}

export function useEnter<T extends HTMLElement>(dependencies: unknown[] = []) {
  const ref = useRef<T>(null);
  const reduced = useReducedMotion();

  useGSAP(
    () => {
      if (!ref.current) return;
      if (reduced) {
        gsap.set(ref.current, { opacity: 1, y: 0, clearProps: 'transform' });
        ref.current.dataset.motion = 'done';
        return;
      }
      gsap.fromTo(
        ref.current,
        { opacity: 0, y: 8 },
        {
          opacity: 1,
          y: 0,
          duration: dur.fast,
          ease: ease.standard,
          onComplete: () => {
            if (ref.current) ref.current.dataset.motion = 'done';
          },
        },
      );
    },
    { dependencies: [reduced, ...dependencies] },
  );

  return ref;
}

export function useProgressTween(value: number, reduced = useReducedMotion()) {
  const ref = useRef<HTMLDivElement>(null);
  const quick = useRef<gsap.QuickToFunc | null>(null);

  useGSAP(
    () => {
      if (!ref.current) return;
      gsap.set(ref.current, { transformOrigin: 'left center', scaleX: 0 });
      quick.current = gsap.quickTo(ref.current, 'scaleX', {
        duration: reduced ? 0 : dur.base,
        ease: 'none',
      });
    },
    { dependencies: [reduced] },
  );

  useEffect(() => {
    quick.current?.(Math.max(0, Math.min(1, value)));
  }, [value]);

  return ref;
}

export interface RippleOptions {
  x: number;
  y: number;
  container: HTMLElement;
}

export function spawnRipple({ x, y, container }: RippleOptions): void {
  if (prefersReducedMotion()) return;
  const ripple = document.createElement('span');
  ripple.setAttribute('aria-hidden', 'true');
  ripple.style.position = 'fixed';
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  ripple.style.width = '12px';
  ripple.style.height = '12px';
  ripple.style.borderRadius = '50%';
  ripple.style.pointerEvents = 'none';
  ripple.style.background = 'var(--color-surface-raised)';
  ripple.style.opacity = '0.5';
  ripple.style.transform = 'translate(-50%, -50%)';
  ripple.style.zIndex = '90';
  container.appendChild(ripple);
  gsap.to(ripple, {
    scale: 24,
    opacity: 0,
    duration: dur.base,
    ease: ease.standard,
    onComplete: () => ripple.remove(),
  });
}
