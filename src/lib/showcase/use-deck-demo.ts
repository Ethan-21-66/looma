'use client';

import { useCallback, useEffect, useState, type RefObject } from 'react';
import { isStaticMotionPreferred } from '@/lib/showcase/raf-scheduler';

/**
 * Bidirectional Per-Deck Living Demo Hook:
 * - Initializes identically (`false`) on SSR and initial client hydration -> zero hydration mismatch.
 * - Holds the demo cleanly ARMED at frame 0 (`isFocused = false`) before entering focus (`>= 55%` visible).
 * - Triggers `isFocused = true` and increments `playKey` when the deck enters `>= 55%` visibility from EITHER scroll direction
 *   (or fills `>= 62%` of viewport height on short/stacked mobile screens).
 * - Automatically re-arms (`isFocused = false`) when the user scrolls completely off the deck (`intersectionRatio <= 0.01`)
 *   either downward or upward — UNLESS `userInteracted` is true (preserving manual user selections).
 * - Under `prefers-reduced-motion` / `Save-Data` (or non-IntersectionObserver test environments like jsdom),
 *   immediately resolves to `isFocused = true`, `staticMode = true` via microtask.
 */
export function useBidirectionalDeckDemo(
  targetRef: RefObject<HTMLElement | null>,
  userInteracted: boolean,
  minRatio = 0.55
): {
  isFocused: boolean;
  playKey: number;
  staticMode: boolean;
  triggerReplay: () => void;
} {
  const [staticMode, setStaticMode] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [playKey, setPlayKey] = useState(0);

  useEffect(() => {
    const el = targetRef.current;
    const isStatic =
      typeof IntersectionObserver !== 'function' || isStaticMotionPreferred();
    if (isStatic) {
      let cancelled = false;
      queueMicrotask(() => {
        if (cancelled) return;
        setStaticMode(true);
        setIsFocused(true);
      });
      return () => {
        cancelled = true;
      };
    }
    if (!el) return;

    let armed = true;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const ratio = entry.intersectionRatio;
        const vh = Math.max(1, window.innerHeight);
        const isTallStackedCard = entry.boundingClientRect.height > vh * 0.85;
        const visibleEnough =
          ratio >= minRatio ||
          (isTallStackedCard
            ? entry.intersectionRect.height >= vh * 0.4
            : entry.intersectionRect.height >= vh * 0.58);
        const completelyOff =
          !entry.isIntersecting ||
          (ratio <= 0.01 && entry.intersectionRect.height <= 4);

        if (visibleEnough) {
          if (armed) {
            armed = false;
            setIsFocused(true);
            setPlayKey((k) => k + 1);
          }
        } else if (completelyOff) {
          // Scrolled completely offscreen (down past OR up past): re-arm unless user manually interacted
          if (!userInteracted) {
            armed = true;
            setIsFocused(false);
          }
        }
      },
      { threshold: [0, 0.01, 0.04, 0.2, 0.32, 0.45, 0.55, 0.7] }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [minRatio, targetRef, userInteracted]);

  const triggerReplay = useCallback(() => {
    setIsFocused(true);
    setPlayKey((k) => k + 1);
  }, []);

  return { isFocused, playKey, staticMode, triggerReplay };
}
