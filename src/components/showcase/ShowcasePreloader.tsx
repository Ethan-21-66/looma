'use client';

import { useEffect, useState } from 'react';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';

const PRELOADER_STORAGE_KEY = 'looma-showcase-preloader-seen';
const PRELOADER_DURATION_MS = 420; // Strictly <= 500ms

/**
 * OPTIONAL (cleanly removable): Non-blocking first-visit top 1px Signal Vermilion
 * hairline + tabular-nums counter (<= 500ms). Skipped on repeat visits via sessionStorage
 * and under prefers-reduced-motion / Save-Data. Never covers Hero content or delays LCP.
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
          }, 140);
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

  const pct = String(Math.round(progress * 100)).padStart(3, '0');

  return (
    <div
      aria-hidden="true"
      data-testid="showcase-preloader"
      className="pointer-events-none fixed inset-x-0 top-0 z-[80] transition-opacity duration-150"
      style={{ opacity: fading ? 0 : 1 }}
    >
      <div
        className="h-px w-full origin-left bg-[var(--accent-primary)]"
        style={{ transform: `scaleX(${Math.max(0.02, progress)})` }}
      />
      <div className="flex justify-end px-4 pt-1.5 sm:px-6">
        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-secondary)]">
          {pct}%
        </span>
      </div>
    </div>
  );
}
