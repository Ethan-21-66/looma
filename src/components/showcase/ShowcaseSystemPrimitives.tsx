'use client';

import { useEffect, useRef, useState } from 'react';
import {
  isFinePointerDevice,
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import { cn } from '@/lib/utils';

const DECODE_GLYPHS = '0123456789ABCDEF·/';
const DECODE_DURATION_MS = 280; // Strictly < 320ms
const MAX_MAGNETIC_PX = 6; // Strictly <= 6px on primary CTA only

/**
 * 1px hairline divider that draws in via scaleX(0 -> 1) over --dur-slow on first entry.
 */
export function LoomDivider({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-loom-divider="true"
      className={cn('loom-divider', className)}
    />
  );
}

/**
 * Mono index-label decode (< 320ms, first entry only, section eyebrows & index labels only).
 * Accessible: renders exact text in SSR and aria-label; instant under reduced-motion / Save-Data.
 */
export function IndexLabelDecode({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const elRef = useRef<HTMLSpanElement | null>(null);
  const decodedRef = useRef(false);
  const [displayText, setDisplayText] = useState(text);
  const [isDecoding, setIsDecoding] = useState(false);

  useEffect(() => {
    const el = elRef.current;
    if (!el || decodedRef.current || isStaticMotionPreferred()) {
      return;
    }

    let unsubRaf: (() => void) | null = null;

    const runDecode = () => {
      if (decodedRef.current) return;
      decodedRef.current = true;
      setIsDecoding(true);
      const start = performance.now();

      unsubRaf = subscribeRaf((now) => {
        const elapsed = now - start;
        const ratio = Math.min(1, elapsed / DECODE_DURATION_MS);
        const settledCount = Math.floor(ratio * text.length);

        if (ratio >= 1) {
          setDisplayText(text);
          setIsDecoding(false);
          unsubRaf?.();
          unsubRaf = null;
          return;
        }

        let next = '';
        for (let i = 0; i < text.length; i++) {
          const ch = text[i];
          if (i < settledCount || ch === ' ' || ch === '·' || ch === '/') {
            next += ch;
          } else {
            const idx =
              (Math.floor(elapsed / 32) + i * 5) % DECODE_GLYPHS.length;
            next += DECODE_GLYPHS[idx];
          }
        }
        setDisplayText(next);
      });
    };

    if (typeof IntersectionObserver !== 'function') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          observer.disconnect();
          runDecode();
        }
      },
      { threshold: 0.2 }
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      unsubRaf?.();
    };
  }, [text]);

  return (
    <span
      ref={elRef}
      data-index-decode="true"
      className={cn(
        'font-mono text-[11px] font-medium tracking-[0.14em] uppercase tabular-nums text-[var(--text-muted)]',
        className
      )}
    >
      {isDecoding ? (
        <>
          <span className="sr-only">{text}</span>
          <span aria-hidden="true">{displayText}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

/**
 * Single runtime mounted once on `/` that drives:
 * 1) Once-only IntersectionObserver scroll reveals (threshold 0.2, opacity + translateY <= 16px, 48ms stagger, max 6 items)
 * 2) 1px divider scaleX draw-in
 * 3) Fine-pointer interaction primitives on ONE shared rAF loop:
 *    - Card 1px hairline border-rim illumination (--mx / --my)
 *    - Primary CTA magnetic pull (<= 6px, spring settle)
 */
export function ShowcaseInteractionRuntime() {
  useEffect(() => {
    if (typeof window === 'undefined' || isStaticMotionPreferred()) {
      return;
    }

    // 1. Once-only IntersectionObserver for reveals & 1px dividers
    let revealObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      const revealNodes = Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-loom-reveal="true"], [data-loom-divider="true"]'
        )
      );

      const viewportThresholdY = window.innerHeight * 0.94;
      for (const node of revealNodes) {
        const rect = node.getBoundingClientRect();
        if (rect.top > viewportThresholdY) {
          node.setAttribute('data-reveal-state', 'pending');
        } else {
          node.setAttribute('data-reveal-state', 'visible');
        }
      }

      revealObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              const target = entry.target as HTMLElement;
              target.setAttribute('data-reveal-state', 'visible');
              revealObserver?.unobserve(target);
            }
          }
        },
        { threshold: 0.2 }
      );

      for (const node of revealNodes) {
        if (node.getAttribute('data-reveal-state') === 'pending') {
          revealObserver.observe(node);
        }
      }
    }

    // 2. Fine-pointer only interaction loop (shared rAF, zero idle spin)
    if (!isFinePointerDevice()) {
      return () => {
        revealObserver?.disconnect();
      };
    }

    let pointerX = -9999;
    let pointerY = -9999;
    let pointerDirty = false;
    let activeRimCard: HTMLElement | null = null;

    // Magnetic primary CTA state (clamped <= 6px)
    const magneticTargets = Array.from(
      document.querySelectorAll<HTMLElement>('[data-magnetic="true"]')
    );
    const magneticState = new Map<
      HTMLElement,
      { cx: number; cy: number; tx: number; ty: number }
    >();
    for (const el of magneticTargets) {
      magneticState.set(el, { cx: 0, cy: 0, tx: 0, ty: 0 });
    }

    let unsubRaf: (() => void) | null = null;

    const ensureLoop = () => {
      if (unsubRaf) return;
      unsubRaf = subscribeRaf(() => {
        let needsAnotherFrame = false;

        if (pointerDirty) {
          pointerDirty = false;

          // Update 1px hairline border-rim (--mx / --my) on hovered rim card
          const hit = document.elementFromPoint(pointerX, pointerY);
          const rimCard = hit?.closest<HTMLElement>('[data-rim-card="true"]') ?? null;

          if (activeRimCard && activeRimCard !== rimCard) {
            activeRimCard.style.setProperty('--rim-active', '0');
          }
          activeRimCard = rimCard;

          if (rimCard) {
            const rect = rimCard.getBoundingClientRect();
            const mx = Math.round(pointerX - rect.left);
            const my = Math.round(pointerY - rect.top);
            rimCard.style.setProperty('--mx', `${mx}px`);
            rimCard.style.setProperty('--my', `${my}px`);
            rimCard.style.setProperty('--rim-active', '1');
          }

          // Compute magnetic target offset (<= 6px) for primary CTA only
          for (const el of magneticTargets) {
            const st = magneticState.get(el);
            if (!st) continue;
            const rect = el.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dx = pointerX - cx;
            const dy = pointerY - cy;
            const radius = Math.max(rect.width * 0.75, 96);
            if (Math.abs(dx) < radius && Math.abs(dy) < 64) {
              st.tx = Math.max(
                -MAX_MAGNETIC_PX,
                Math.min(MAX_MAGNETIC_PX, dx * 0.14)
              );
              st.ty = Math.max(
                -MAX_MAGNETIC_PX,
                Math.min(MAX_MAGNETIC_PX, dy * 0.18)
              );
            } else {
              st.tx = 0;
              st.ty = 0;
            }
          }
        }

        // Smooth spring settle on magnetic primary CTA
        for (const el of magneticTargets) {
          const st = magneticState.get(el);
          if (!st) continue;
          const diffX = st.tx - st.cx;
          const diffY = st.ty - st.cy;
          if (Math.abs(diffX) > 0.08 || Math.abs(diffY) > 0.08) {
            st.cx += diffX * 0.22;
            st.cy += diffY * 0.22;
            el.style.setProperty('--mag-x', `${st.cx.toFixed(2)}px`);
            el.style.setProperty('--mag-y', `${st.cy.toFixed(2)}px`);
            needsAnotherFrame = true;
          } else if (st.cx !== st.tx || st.cy !== st.ty) {
            st.cx = st.tx;
            st.cy = st.ty;
            el.style.setProperty('--mag-x', `${st.cx}px`);
            el.style.setProperty('--mag-y', `${st.cy}px`);
          }
        }

        if (!needsAnotherFrame && !pointerDirty) {
          unsubRaf?.();
          unsubRaf = null;
        }
      });
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerDirty = true;
      ensureLoop();
    };

    const handlePointerLeave = () => {
      if (activeRimCard) {
        activeRimCard.style.setProperty('--rim-active', '0');
        activeRimCard = null;
      }
      for (const st of magneticState.values()) {
        st.tx = 0;
        st.ty = 0;
      }
      pointerX = -9999;
      pointerY = -9999;
      ensureLoop();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);

    return () => {
      revealObserver?.disconnect();
      unsubRaf?.();
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, []);

  return null;
}
