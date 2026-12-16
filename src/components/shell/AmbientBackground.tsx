'use client';

import { memo, useEffect, useRef, useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const emptySubscribe = () => () => {};

function AmbientBackgroundImpl() {
  const rootRef = useRef<HTMLDivElement>(null);
  const ambientMotion = useWorkspaceStore((s) => s.ambientMotion);
  const reducedMotionOverride = useWorkspaceStore(
    (s) => s.reducedMotionOverride
  );
  const isStreaming = useWorkspaceStore((s) => Boolean(s.streamingThreadId));
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme !== 'light' : true;
  const animate = ambientMotion !== false && !reducedMotionOverride;

  // Pause CSS animations while tab is hidden without causing React re-renders
  useEffect(() => {
    const syncVisibility = () => {
      rootRef.current?.setAttribute(
        'data-paused',
        document.hidden ? 'true' : 'false'
      );
    };

    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, []);

  // Pointer-driven coral grid spotlight via rAF-coalesced CSS custom properties
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isTouchOnly =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: none)').matches;

    if (!animate || prefersReduced || isTouchOnly) {
      root.style.setProperty('--cursor-grid-opacity', '0');
      return;
    }

    let rafId: number | null = null;
    let latestX = -9999;
    let latestY = -9999;

    const flushPointer = () => {
      rafId = null;
      root.style.setProperty('--mx', `${latestX}px`);
      root.style.setProperty('--my', `${latestY}px`);
      root.style.setProperty('--cursor-grid-opacity', '1');
    };

    const handlePointerMove = (event: PointerEvent) => {
      latestX = event.clientX;
      latestY = event.clientY;
      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushPointer);
      }
    };

    const handlePointerLeave = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      root.style.setProperty('--cursor-grid-opacity', '0');
    };

    window.addEventListener('pointermove', handlePointerMove, {
      passive: true,
    });
    document.documentElement.addEventListener(
      'pointerleave',
      handlePointerLeave
    );

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('pointermove', handlePointerMove);
      document.documentElement.removeEventListener(
        'pointerleave',
        handlePointerLeave
      );
    };
  }, [animate]);

  const gridLineColor = isDark
    ? 'rgba(255, 255, 255, 0.035)'
    : 'rgba(0, 0, 0, 0.05)';

  return (
    <div
      ref={rootRef}
      aria-hidden="true"
      data-testid="ambient-mesh"
      data-theme-mesh={isDark ? 'dark' : 'light'}
      data-streaming={isStreaming ? 'true' : 'false'}
      data-paused="false"
      data-motion={animate ? 'active' : 'reduced'}
      className={cn(
        'pointer-events-none fixed inset-0 z-0 overflow-hidden contain-strict transition-colors duration-300',
        /* Layer 1: Solid Base */
        isDark ? 'bg-[#07080d]' : 'bg-[#f6f6f8]'
      )}
    >
      {/* Layer 2: Three Drifting Glow Orbs (transform-only GPU composited) */}
      <div
        className={cn(
          'absolute inset-0',
          isDark ? 'mix-blend-screen' : 'mix-blend-normal'
        )}
      >
        <div
          className={cn(
            'ambient-orb absolute -top-[18vmax] -left-[12vmax] h-[55vmax] w-[55vmax]',
            animate && 'studio-sweep-a'
          )}
          style={{
            opacity: 'var(--ambient-orb-coral-opacity)',
            background:
              'radial-gradient(circle at 50% 50%, #f0663f 0%, rgba(240, 102, 63, 0.35) 38%, transparent 70%)',
          }}
        />

        <div
          className={cn(
            'ambient-orb absolute -right-[14vmax] -bottom-[20vmax] h-[60vmax] w-[60vmax]',
            animate && 'studio-sweep-b'
          )}
          style={{
            opacity: 'var(--ambient-orb-indigo-opacity)',
            background:
              'radial-gradient(circle at 50% 50%, #3b4cca 0%, rgba(59, 76, 202, 0.35) 38%, transparent 70%)',
          }}
        />

        <div
          className={cn(
            'ambient-orb absolute top-[28%] left-[34%] h-[35vmax] w-[35vmax]',
            animate && 'studio-sweep-c'
          )}
          style={{
            opacity: 'var(--ambient-orb-violet-opacity)',
            background:
              'radial-gradient(circle at 50% 50%, #7c3aed 0%, rgba(124, 58, 237, 0.32) 38%, transparent 70%)',
          }}
        />
      </div>

      {/* Layer 3: Static Technical Grid (48px) with radial vignette mask */}
      <svg
        className="studio-vignette-mask absolute inset-0 h-full w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="studio-coord-grid"
            width="48"
            height="48"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 48 0 L 0 0 0 48"
              fill="none"
              stroke={gridLineColor}
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#studio-coord-grid)" />
      </svg>

      {/* Layer 4: Cursor-Lit Coral Grid (~240px soft spotlight) */}
      {animate && (
        <div
          data-testid="ambient-cursor-grid"
          className="ambient-cursor-grid absolute inset-0"
        />
      )}

      {/* Layer 5: Diagonal Scanner Sweep (transform-only) */}
      {animate && (
        <div
          data-testid="ambient-scanner-sweep"
          className="ambient-scanner-sweep absolute inset-0"
        />
      )}

      {/* Layer 6: Subtle Static Film Grain (Anti-Banding) */}
      <svg
        className={cn(
          'absolute inset-0 h-full w-full transform-gpu mix-blend-overlay [backface-visibility:hidden]',
          isDark ? 'opacity-[0.05]' : 'opacity-[0.03]'
        )}
        xmlns="http://www.w3.org/2000/svg"
      >
        <filter id="ambient-film-grain">
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.8"
            numOctaves="3"
            stitchTiles="stitch"
          />
        </filter>
        <rect width="100%" height="100%" filter="url(#ambient-film-grain)" />
      </svg>
    </div>
  );
}

export const AmbientBackground = memo(AmbientBackgroundImpl);
