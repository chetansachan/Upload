import { useRef, useState } from 'react';
import styles from './compare.module.css';

export function CompareSlider({
  originalUrl,
  compressedUrl,
  alt,
  savingsPercent,
  originalSize,
  compressedSize,
}: {
  originalUrl: string;
  compressedUrl: string;
  alt: string;
  savingsPercent: number;
  originalSize: string;
  compressedSize: string;
}) {
  const [position, setPosition] = useState(50);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const updateFromClientX = (clientX: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width === 0) return;
    const percent = ((clientX - rect.left) / rect.width) * 100;
    setPosition(Math.min(100, Math.max(0, percent)));
  };

  return (
    <div className={styles.root}>
      <div
        ref={stageRef}
        className={styles.stage}
        onPointerDown={(event) => {
          dragging.current = true;
          event.currentTarget.setPointerCapture?.(event.pointerId);
          updateFromClientX(event.clientX);
        }}
        onPointerMove={(event) => {
          if (dragging.current) updateFromClientX(event.clientX);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <img src={originalUrl} alt={alt} className={styles.image} draggable={false} referrerPolicy="no-referrer" />
        <div className={styles.overlay} style={{ clipPath: `inset(0 0 0 ${position}%)` }}>
          <img
            src={compressedUrl}
            alt={`Compressed version of ${alt}`}
            className={styles.image}
            draggable={false}
            referrerPolicy="no-referrer"
          />
        </div>
        <span className={styles.labelLeft}>Original · {originalSize}</span>
        <span className={styles.labelRight}>Compressed · {compressedSize}</span>
        <span className={styles.divider} style={{ left: `${position}%` }} aria-hidden="true" />
        <div
          className={styles.handle}
          role="slider"
          tabIndex={0}
          aria-label="Compare original and compressed image"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${Math.round(position)}% original shown`}
          style={{ left: `${position}%` }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              setPosition((current) => Math.max(0, current - 5));
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              setPosition((current) => Math.min(100, current + 5));
            } else if (event.key === 'Home') {
              event.preventDefault();
              setPosition(0);
            } else if (event.key === 'End') {
              event.preventDefault();
              setPosition(100);
            }
          }}
        >
          <span aria-hidden="true">↔</span>
        </div>
      </div>
      <p className={styles.caption}>
        The compressed copy is {savingsPercent}% smaller with no visible quality loss.
      </p>
    </div>
  );
}
