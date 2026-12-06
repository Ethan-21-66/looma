'use client';

import { useEffect, useState } from 'react';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';

const PRELOADER_STORAGE_KEY = 'looma-showcase-preloader-seen';
const PRELOADER_DURATION_MS = 360; // Strictly <= 400ms, single 1px top hairline only

/**
 * OPTIONAL (cleanly removable): Non-blocking first-visit single 1px Signal Vermilion
 * top hairline (<= 400ms, no counter). Skipped on repeat visits via sessionStorage
 * and under prefers-reduced-motion / Save-Data. Never delays first content or LCP.
 */
export function ShowcasePreloader() {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || isStaticMotionPreferred()) return;
    try {
      if (window.sessionStorage.getItem(PRELOADER_STORAGE_KEY) === '1') {
        return;
      }
      window.sessionStorage.setItem(PRELOADER_STORAGE_KEY, '1');
    } catch {
      return;
    }

    let cancelled = false;
    let fadeTimer = 0;
    let unsub: (() => void) | null = null;
    const start = performance.now();

    const initTimer = window.setTimeout(() => {
      if (cancelled) return;
      setVisible(true);
      unsub = subscribeRaf((now) => {
        if (cancelled) return;
        const ratio = Math.min(1, (now - start) / PRELOADER_DURATION_MS);
        const eased = 1 - Math.pow(1 - ratio, 3);
        setProgress(eased);
        if (ratio >= 1) {
          unsub?.();
          unsub = null;
          setFading(true);
          fadeTimer = window.setTimeout(() => {
            if (!cancelled) setVisible(false);
          }, 120);
        }
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.clearTimeout(fadeTimer);
      unsub?.();
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="showcase-preloader"
      className="pointer-events-none fixed inset-x-0 top-0 z-[80] transition-opacity duration-120"
      style={{ opacity: fading ? 0 : 1 }}
    >
      <div
        className="h-px w-full origin-left bg-[var(--accent-primary)]"
        style={{ transform: `scaleX(${Math.max(0.02, progress)})` }}
      />
    </div>
  );
}
