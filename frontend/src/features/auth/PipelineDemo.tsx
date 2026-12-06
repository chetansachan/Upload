import { useRef, useState } from 'react';
import { CheckIcon, PauseIcon, PlayIcon } from '@primer/octicons-react';
import { Button } from '../../design-system/components/ui';
import { gsap, useGSAP } from '../../motion/gsap';
import { useReducedMotion } from '../../motion/primitives';
import { dur, ease } from '../../motion/tokens';
import styles from './auth.module.css';

const STEPS = ['Ingest', 'Threat Scan', 'Variants', 'PDF Text', 'Verified'];

export function PipelineDemo() {
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(!reduced);
  const ref = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const element = ref.current;
      if (!element) return;

      if (reduced || !playing) {
        gsap.set(element.querySelectorAll('[data-demo-step], [data-demo-bar], [data-demo-check]'), {
          opacity: 1,
          scaleX: 1,
          clearProps: 'transform',
        });
        element.dataset.motion = 'done';
        return;
      }

      const timeline = gsap.timeline({ repeat: -1, repeatDelay: 0.8, defaults: { ease: ease.standard } });
      timeline
        .fromTo(
          element.querySelectorAll('[data-demo-step]'),
          { opacity: 0.35, y: 4 },
          { opacity: 1, y: 0, duration: dur.fast, stagger: dur.fast, clearProps: 'transform' },
        )
        .fromTo(
          element.querySelector('[data-demo-bar]'),
          { scaleX: 0 },
          { scaleX: 1, duration: dur.slow, transformOrigin: 'left center' },
          '<',
        )
        .to(element.querySelector('[data-demo-check]'), { opacity: 1, duration: dur.fast }, '<0.2');

      return () => {
        timeline.kill();
      };
    },
    { scope: ref, dependencies: [reduced, playing] },
  );

  return (
    <div className={styles.demo} ref={ref} data-motion="done">
      <div className={styles.demoHeader}>
        <span className={styles.demoTitle}>Processing demo</span>
        {!reduced ? (
          <Button
            size="sm"
            variant="ghost"
            icon={playing ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
            onClick={() => setPlaying((current) => !current)}
            aria-label={playing ? 'Pause pipeline demo' : 'Play pipeline demo'}
          >
            {playing ? 'Pause' : 'Play'}
          </Button>
        ) : (
          <span className="small muted">Reduced motion</span>
        )}
      </div>
      <ol className={styles.demoSteps}>
        {STEPS.map((step, index) => (
          <li key={step} className={styles.demoStep} data-demo-step>
            <span className={styles.demoDot} aria-hidden="true">
              {index === STEPS.length - 1 ? <CheckIcon size={12} data-demo-check /> : index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      <div className={styles.demoBar} aria-hidden="true">
        <span className={styles.demoBarFill} data-demo-bar />
      </div>
      <p className="visually-hidden">
        Demo of the processing pipeline: a file is uploaded, scanned, thumbnails and PDF text are generated, then the
        file is done.
      </p>
    </div>
  );
}
