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
 * 1px hairline divider that draws outward from center (scaleX 0 -> 1)
 * via CSS scroll-driven animation-timeline: view() where supported,
 * with position-derived IntersectionObserver fallback.
 */
export function LoomDivider({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      data-loom-divider="true"
      className={cn('loom-deck-divider', className)}
    />
  );
}

/**
 * Mono index-label decode (< 320ms, first entry only, section eyebrows & index labels only).
 * Accessible: renders exact text in SSR and sr-only; instant under reduced-motion / Save-Data
 * or when a section was already passed during an anchor jump.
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

    const runDecode = (durationMs = DECODE_DURATION_MS) => {
      if (decodedRef.current) return;
      decodedRef.current = true;
      setIsDecoding(true);
      const start = performance.now();

      unsubRaf = subscribeRaf((now) => {
        const elapsed = now - start;
        const ratio = Math.min(1, elapsed / durationMs);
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

    const parentSection = el.closest<HTMLElement>('[data-deck-section="true"]');
    const handleDeckEnter = (event: Event) => {
      const passed = (event as CustomEvent<{ passed?: boolean }>).detail?.passed;
      if (passed) {
        decodedRef.current = true;
        return;
      }
      runDecode(DECODE_DURATION_MS);
    };

    if (parentSection) {
      parentSection.addEventListener('looma:deck-enter', handleDeckEnter);
    }

    let observer: IntersectionObserver | null = null;
    if (!parentSection && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            observer?.disconnect();
            runDecode(DECODE_DURATION_MS);
          }
        },
        { threshold: 0.15 }
      );
      observer.observe(el);
    }

    return () => {
      parentSection?.removeEventListener('looma:deck-enter', handleDeckEnter);
      observer?.disconnect();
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
 * 1) Position-derived, fast-scroll-safe choreographed section entry sequences
 *    (normal scroll -> 'entered', anchor jump -> 240ms 'settled', skipped above -> instant 'passed')
 * 2) Once-only IntersectionObserver + scroll position reconciliation for reveals & 1px dividers
 * 3) Fallback transform-only 10px inner parallax when CSS animation-timeline: view() is unsupported
 * 4) Fine-pointer interaction primitives on ONE shared rAF loop:
 *    - Card 1px hairline border-rim illumination (--mx / --my)
 *    - Primary CTA magnetic pull (<= 6px, spring settle)
 */
export function ShowcaseInteractionRuntime() {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isStaticMotionPreferred()) {
      document.documentElement.classList.remove('reveal-ready');
      const staticDecks = Array.from(
        document.querySelectorAll<HTMLElement>('[data-deck-section="true"]')
      );
      for (const deck of staticDecks) {
        deck.setAttribute('data-deck-state', 'passed');
      }
      return;
    }

    const deckSections = Array.from(
      document.querySelectorAll<HTMLElement>('[data-deck-section="true"]')
    );
    const heroScaleDeck = document.querySelector<HTMLElement>(
      '[data-hero-scale-deck="true"]'
    );
    const revealNodes = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-loom-reveal="true"], [data-loom-divider="true"]'
      )
    );

    const vhInit = Math.max(1, window.innerHeight);

    // Initialize every feature deck strictly hidden ('pending') unless already scrolled into/past view
    for (const sec of deckSections) {
      const rect = sec.getBoundingClientRect();
      if (rect.bottom < vhInit * 0.12) {
        sec.setAttribute('data-deck-state', 'passed');
      } else if (rect.top <= vhInit * 0.80) {
        sec.setAttribute('data-deck-state', 'entered');
        sec.dispatchEvent(new CustomEvent('looma:deck-enter'));
      } else {
        sec.setAttribute('data-deck-state', 'pending');
      }
    }

    for (const node of revealNodes) {
      const rect = node.getBoundingClientRect();
      if (rect.top > vhInit * 0.94) {
        node.setAttribute('data-reveal-state', 'pending');
      } else {
        node.setAttribute('data-reveal-state', 'visible');
      }
    }

    const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

    const updateHeroPreviewScale = () => {
      if (!heroScaleDeck) return;
      const vh = Math.max(1, window.innerHeight);
      const r = heroScaleDeck.getBoundingClientRect();
      // Smoothly step forward from scale(0.975) at fold edge -> scale(1.0) as visitor scrolls toward preview
      const ratio = clamp01((vh * 0.86 - r.top) / (vh * 0.56));
      const eased = 1 - Math.pow(1 - ratio, 2);
      const scale = 0.975 + 0.025 * eased;
      heroScaleDeck.style.transform = `scale(${scale.toFixed(4)})`;
    };

    const reconcilePositions = () => {
      const vh = Math.max(1, window.innerHeight);
      updateHeroPreviewScale();

      for (const sec of deckSections) {
        const state = sec.getAttribute('data-deck-state');
        if (state === 'entered' || state === 'passed') continue;

        const rect = sec.getBoundingClientRect();
        if (rect.bottom < vh * 0.12) {
          // Skipped completely above viewport (deep-link / anchor jump) -> instant final state
          sec.setAttribute('data-deck-state', 'passed');
          sec.dispatchEvent(
            new CustomEvent('looma:deck-enter', { detail: { passed: true } })
          );
          continue;
        }

        // Trigger strictly once section penetrates >= 18-22% into viewport (no premature flat peeking)
        const penetratedPx = vh - rect.top;
        if (rect.top <= vh * 0.82 && penetratedPx >= vh * 0.18) {
          sec.setAttribute('data-deck-state', 'entered');
          sec.dispatchEvent(
            new CustomEvent('looma:deck-enter', { detail: { passed: false } })
          );
        }
      }

      for (const node of revealNodes) {
        if (node.getAttribute('data-reveal-state') !== 'pending') continue;
        const rect = node.getBoundingClientRect();
        if (rect.bottom < vh * 0.15 || rect.top <= vh * 0.90) {
          node.setAttribute('data-reveal-state', 'visible');
        }
      }
    };

    updateHeroPreviewScale();

    let scrollCheckScheduled = false;
    let unsubScrollCheck: (() => void) | null = null;
    const scheduleReconcile = () => {
      if (scrollCheckScheduled) return;
      scrollCheckScheduled = true;
      unsubScrollCheck = subscribeRaf(() => {
        scrollCheckScheduled = false;
        unsubScrollCheck?.();
        unsubScrollCheck = null;
        reconcilePositions();
      });
    };

    let revealObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      revealObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            reconcilePositions();
          }
        },
        { rootMargin: '0px 0px -15% 0px', threshold: [0.05, 0.18, 0.25] }
      );

      for (const sec of deckSections) {
        if (sec.getAttribute('data-deck-state') === 'pending') {
          revealObserver.observe(sec);
        }
      }
      for (const node of revealNodes) {
        if (node.getAttribute('data-reveal-state') === 'pending') {
          revealObserver.observe(node);
        }
      }
    }

    const handleDocumentClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest<HTMLAnchorElement>('a[href^="#"]');
      if (anchor) {
        window.setTimeout(reconcilePositions, 120);
        window.setTimeout(reconcilePositions, 420);
      }
    };

    const handleHashChange = () => {
      scheduleReconcile();
    };

    window.addEventListener('scroll', scheduleReconcile, { passive: true });
    window.addEventListener('resize', scheduleReconcile, { passive: true });
    window.addEventListener('hashchange', handleHashChange);
    document.addEventListener('click', handleDocumentClick);

    // 2. Fine-pointer only interaction loop (shared rAF, zero idle spin)
    if (!isFinePointerDevice()) {
      return () => {
        revealObserver?.disconnect();
        unsubScrollCheck?.();
        window.removeEventListener('scroll', scheduleReconcile);
        window.removeEventListener('resize', scheduleReconcile);
        window.removeEventListener('hashchange', handleHashChange);
        document.removeEventListener('click', handleDocumentClick);
      };
    }

    let pointerX = -9999;
    let pointerY = -9999;
    let pointerDirty = false;
    let activeRimCard: HTMLElement | null = null;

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

          const hit = document.elementFromPoint(pointerX, pointerY);
          const rimCard =
            hit?.closest<HTMLElement>('[data-rim-card="true"]') ?? null;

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
      unsubScrollCheck?.();
      unsubRaf?.();
      window.removeEventListener('scroll', scheduleReconcile);
      window.removeEventListener('resize', scheduleReconcile);
      window.removeEventListener('hashchange', handleHashChange);
      document.removeEventListener('click', handleDocumentClick);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, []);

  return null;
}
