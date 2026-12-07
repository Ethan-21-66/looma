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
const DECK_LERP = 0.18; // Smooth damped scroll-deck interpolation at 60fps

interface DeckMotionState {
  el: HTMLElement;
  kind: string;
  cy: number;
  cScale: number;
  cOpacity: number;
  cRule: number;
  inPlateau: boolean;
  decodedOnce: boolean;
  sheenTimer: number | null;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

/**
 * 1px hairline divider that draws cleanly with --deck-rule (0 -> 1)
 * via the shared Bidirectional Scroll Deck Engine.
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
 * Accessible: renders exact text in SSR and sr-only; instant under reduced-motion / Save-Data.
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

    const parentDeck = el.closest<HTMLElement>('[data-scroll-deck="true"]');
    const handleDeckEnter = (event: Event) => {
      const passed = (event as CustomEvent<{ passed?: boolean }>).detail?.passed;
      if (passed) {
        decodedRef.current = true;
        return;
      }
      runDecode(DECODE_DURATION_MS);
    };

    if (parentDeck) {
      parentDeck.addEventListener('looma:deck-enter', handleDeckEnter);
    }

    let observer: IntersectionObserver | null = null;
    if (!parentDeck && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            observer?.disconnect();
            runDecode(DECODE_DURATION_MS);
          }
        },
        { threshold: 0.2 }
      );
      observer.observe(el);
    }

    return () => {
      parentDeck?.removeEventListener('looma:deck-enter', handleDeckEnter);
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
 * Compute non-overlapping bidirectional target (--deck-y, --deck-scale, --deck-opacity, --deck-rule, d)
 * from the untransformed outer <section> bounding box (zero sticky overlap, zero feedback jitter).
 */
function computeDeckTarget(
  el: HTMLElement,
  kind: string,
  vh: number,
  scrollY: number,
  maxScroll: number
): { y: number; scale: number; opacity: number; rule: number; d: number } {
  // Hero Preview frame: subtle transform-only dock (<= 20px) handing off into 02 · ROUTE
  if (kind === 'hero-preview') {
    const dockProgress = clamp01(scrollY / Math.max(260, vh * 0.72));
    return {
      y: 20 * smoothstep01(dockProgress),
      scale: 1,
      opacity: 1,
      rule: 1,
      d: 0,
    };
  }

  // Boundary clamp: Final CTA is ALWAYS locked crisp when near page bottom
  const distFromBottom = maxScroll - scrollY;
  if (kind === 'final-cta' && distFromBottom <= 300) {
    return { y: 0, scale: 1, opacity: 1, rule: 1, d: 0 };
  }

  const rect = el.getBoundingClientRect();
  const vpCenter = vh * 0.5;
  const secCenter = (rect.top + rect.bottom) * 0.5;

  // Keep tall sections (e.g. Live Console or stacked mobile decks) fully clear across their body
  const halfCore = Math.max(0, (rect.height - vh * 0.72) * 0.5);
  const coreTop = secCenter - halfCore;
  const coreBottom = secCenter + halfCore;
  const anchorY =
    vpCenter < coreTop ? coreTop : vpCenter > coreBottom ? coreBottom : vpCenter;

  const rawD = (anchorY - vpCenter) / (vh * 0.72);
  const d = rawD < -1 ? -1 : rawD > 1 ? 1 : rawD;

  // Keep Section 07 crisp above Final CTA (never ghosts above the closing CTA band)
  if (kind === 'console-preview' && d < -0.28 && distFromBottom <= 440) {
    return { y: 0, scale: 1, opacity: 1, rule: 1, d: 0 };
  }

  // Focus plateau: |d| <= 0.30 -> locked at full optical clarity
  if (Math.abs(d) <= 0.3) {
    return { y: 0, scale: 1, opacity: 1, rule: 1, d };
  }

  // Bottom side (entering from bottom on scroll DOWN / exiting downward on scroll UP): d in (0.30, 1.0]
  if (d > 0.3) {
    const s = smoothstep01((d - 0.3) / 0.7);
    return {
      y: 48 * s,
      scale: 1 - 0.045 * s, // 1 -> 0.955
      opacity: 1 - 0.82 * s, // 1 -> 0.18
      rule: 1 - s,
      d,
    };
  }

  // Top side (exiting upward on scroll DOWN / re-entering from top on scroll UP): d in [-1.0, -0.30)
  const s = smoothstep01((-d - 0.3) / 0.7);
  return {
    y: -36 * s,
    scale: 1 - 0.04 * s, // 1 -> 0.96
    opacity: 1 - 0.72 * s, // 1 -> 0.28
    rule: 1 - 0.8 * s,
    d,
  };
}

function writeDeckVars(
  el: HTMLElement,
  y: number,
  scale: number,
  opacity: number,
  rule: number
) {
  el.style.setProperty('--deck-y', `${y.toFixed(2)}px`);
  el.style.setProperty('--deck-scale', scale.toFixed(4));
  el.style.setProperty('--deck-opacity', opacity.toFixed(4));
  el.style.setProperty('--deck-rule', rule.toFixed(4));
}

/**
 * Unified Non-Overlapping Bidirectional Scroll Deck Engine + Fine-Pointer Interaction Runtime
 * Mounted once on `/` and driven by ONE shared passive-scroll + rAF loop (zero idle spin, zero sticky overlap):
 * 1) Symmetric scroll-linked deck arrival & exit in BOTH directions (scroll DOWN and scroll UP):
 *    translateY(48px -> 0), scale(0.955 -> 1), opacity(0.18 -> 1) into focus, symmetric softening on exit.
 * 2) Latches `data-hero-settled="true"` once initial Hero entrance finishes so theme switches never blank-flash.
 * 3) Fine-pointer 1px hairline border-rim illumination (--mx / --my) & primary CTA magnetic pull (<= 6px).
 */
export function ShowcaseInteractionRuntime() {
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const deckEls = Array.from(
      document.querySelectorAll<HTMLElement>('[data-scroll-deck="true"]')
    );

    if (isStaticMotionPreferred()) {
      delete document.documentElement.dataset.scrollChoreo;
      document.documentElement.dataset.heroSettled = 'true';
      for (const el of deckEls) {
        writeDeckVars(el, 0, 1, 1, 1);
      }
      return;
    }

    document.documentElement.dataset.scrollChoreo = 'ready';

    // Permanently latch hero as settled after initial mount reveal (~950ms) so Obsidian <-> Warm Paper
    // theme toggles or hydration updates can NEVER hide or replay the hero animations
    const heroSettleTimer = window.setTimeout(() => {
      document.documentElement.dataset.heroSettled = 'true';
    }, 950);

    const vhInit = Math.max(1, window.innerHeight);
    const scrollYInit = window.scrollY || window.pageYOffset || 0;
    const docHInit = Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight,
      vhInit
    );
    const maxScrollInit = Math.max(0, docHInit - vhInit);

    const decks: DeckMotionState[] = deckEls.map((el) => {
      const kind = el.getAttribute('data-scroll-deck-kind') ?? 'feature';
      const initial = computeDeckTarget(
        el,
        kind,
        vhInit,
        scrollYInit,
        maxScrollInit
      );
      writeDeckVars(el, initial.y, initial.scale, initial.opacity, initial.rule);
      const inPlateau = Math.abs(initial.d) <= 0.3;
      if (inPlateau || initial.d < -0.3) {
        el.dispatchEvent(
          new CustomEvent('looma:deck-enter', {
            detail: { passed: initial.d < -0.3 },
          })
        );
      }
      return {
        el,
        kind,
        cy: initial.y,
        cScale: initial.scale,
        cOpacity: initial.opacity,
        cRule: initial.rule,
        inPlateau,
        decodedOnce: inPlateau || initial.d < -0.3,
        sheenTimer: null,
      };
    });

    const finePointer = isFinePointerDevice();
    let pointerX = -9999;
    let pointerY = -9999;
    let pointerDirty = false;
    let scrollDirty = false;
    let forceSnap = false;
    let activeRimCard: HTMLElement | null = null;

    const magneticTargets = finePointer
      ? Array.from(
          document.querySelectorAll<HTMLElement>('[data-magnetic="true"]')
        )
      : [];
    const magneticState = new Map<
      HTMLElement,
      { cx: number; cy: number; tx: number; ty: number }
    >();
    for (const el of magneticTargets) {
      magneticState.set(el, { cx: 0, cy: 0, tx: 0, ty: 0 });
    }

    const triggerFocusSheen = (st: DeckMotionState) => {
      if (st.kind === 'hero-preview' || st.kind === 'final-cta') return;
      if (st.sheenTimer !== null) {
        window.clearTimeout(st.sheenTimer);
      }
      st.el.removeAttribute('data-sheen-active');
      requestAnimationFrame(() => {
        st.el.setAttribute('data-sheen-active', 'true');
      });
      st.sheenTimer = window.setTimeout(() => {
        st.el.removeAttribute('data-sheen-active');
        st.sheenTimer = null;
      }, 580);
    };

    let unsubRaf: (() => void) | null = null;

    const ensureLoop = () => {
      if (unsubRaf) return;
      unsubRaf = subscribeRaf((_now, dt) => {
        let needsAnotherFrame = false;
        const snapNow = forceSnap;
        forceSnap = false;

        const dtFrames = Math.min(3, Math.max(0.5, dt / 16.667));
        const alpha = snapNow ? 1 : 1 - Math.pow(1 - DECK_LERP, dtFrames);
        const vh = Math.max(1, window.innerHeight);
        const scrollY = window.scrollY || window.pageYOffset || 0;
        const docH = Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight,
          vh
        );
        const maxScroll = Math.max(0, docH - vh);
        scrollDirty = false;

        // 1. Bidirectional Scroll Deck Engine (normal flow, zero overlap)
        for (const st of decks) {
          const target = computeDeckTarget(
            st.el,
            st.kind,
            vh,
            scrollY,
            maxScroll
          );

          if (Math.abs(target.d) <= 0.3) {
            if (!st.inPlateau) {
              st.inPlateau = true;
              if (!snapNow) triggerFocusSheen(st);
              if (!st.decodedOnce) {
                st.decodedOnce = true;
                st.el.dispatchEvent(
                  new CustomEvent('looma:deck-enter', {
                    detail: { passed: false },
                  })
                );
              }
            }
          } else if (Math.abs(target.d) > 0.4) {
            st.inPlateau = false;
            if (target.d < -0.4 && !st.decodedOnce) {
              st.decodedOnce = true;
              st.el.dispatchEvent(
                new CustomEvent('looma:deck-enter', {
                  detail: { passed: true },
                })
              );
            }
          }

          const dy = target.y - st.cy;
          const dScale = target.scale - st.cScale;
          const dOp = target.opacity - st.cOpacity;
          const dRule = target.rule - st.cRule;

          if (
            !snapNow &&
            (Math.abs(dy) > 0.08 ||
              Math.abs(dScale) > 0.0004 ||
              Math.abs(dOp) > 0.001 ||
              Math.abs(dRule) > 0.001)
          ) {
            st.cy += dy * alpha;
            st.cScale += dScale * alpha;
            st.cOpacity += dOp * alpha;
            st.cRule += dRule * alpha;
            writeDeckVars(st.el, st.cy, st.cScale, st.cOpacity, st.cRule);
            needsAnotherFrame = true;
          } else if (
            st.cy !== target.y ||
            st.cScale !== target.scale ||
            st.cOpacity !== target.opacity ||
            st.cRule !== target.rule
          ) {
            st.cy = target.y;
            st.cScale = target.scale;
            st.cOpacity = target.opacity;
            st.cRule = target.rule;
            writeDeckVars(st.el, st.cy, st.cScale, st.cOpacity, st.cRule);
          }
        }

        // 2. Fine-pointer hairline rim (--mx / --my) + primary CTA magnetic pull (<= 6px)
        if (finePointer && (pointerDirty || needsAnotherFrame)) {
          const hadPointerMove = pointerDirty;
          pointerDirty = false;

          if (pointerX > -1000 && pointerY > -1000) {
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
          }

          if (hadPointerMove) {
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

        if (!needsAnotherFrame && !pointerDirty && !scrollDirty) {
          unsubRaf?.();
          unsubRaf = null;
        }
      });
    };

    const handleScrollOrResize = () => {
      scrollDirty = true;
      ensureLoop();
    };

    const handleHashJump = () => {
      forceSnap = true;
      scrollDirty = true;
      ensureLoop();
      requestAnimationFrame(() => {
        forceSnap = true;
        scrollDirty = true;
        ensureLoop();
      });
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!finePointer) return;
      if (event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      pointerDirty = true;
      ensureLoop();
    };

    const handlePointerLeave = () => {
      if (!finePointer) return;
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
      pointerDirty = true;
      ensureLoop();
    };

    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('hashchange', handleHashJump);
    if (finePointer) {
      window.addEventListener('pointermove', handlePointerMove, {
        passive: true,
      });
      document.addEventListener('pointerleave', handlePointerLeave);
    }

    ensureLoop();

    return () => {
      window.clearTimeout(heroSettleTimer);
      unsubRaf?.();
      for (const st of decks) {
        if (st.sheenTimer !== null) {
          window.clearTimeout(st.sheenTimer);
        }
      }
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('hashchange', handleHashJump);
      if (finePointer) {
        window.removeEventListener('pointermove', handlePointerMove);
        document.removeEventListener('pointerleave', handlePointerLeave);
      }
    };
  }, []);

  return null;
}
