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

  const gridLineColor = isDark
    ? 'rgba(255, 255, 255, 0.025)'
    : 'rgba(0, 0, 0, 0.035)';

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
        isDark ? 'bg-[#090A0D]' : 'bg-[#F7F7F8]'
      )}
    >
      {/* Two ultra-soft, slow-drifting radial glows (GPU transform-only) */}
      <div
        className={cn(
          'absolute inset-0',
          isDark ? 'mix-blend-screen' : 'mix-blend-normal'
        )}
      >
        <div
          className={cn(
            'ambient-orb absolute -top-[18vmax] -left-[14vmax] h-[54vmax] w-[54vmax]',
            animate && 'studio-sweep-a'
          )}
          style={{
            opacity: 'var(--ambient-orb-coral-opacity)',
            background:
              'radial-gradient(circle at 50% 50%, #f0663f 0%, rgba(240, 102, 63, 0.28) 40%, transparent 72%)',
          }}
        />

        <div
          className={cn(
            'ambient-orb absolute -right-[16vmax] -bottom-[22vmax] h-[58vmax] w-[58vmax]',
            animate && 'studio-sweep-b'
          )}
          style={{
            opacity: 'var(--ambient-orb-indigo-opacity)',
            background:
              'radial-gradient(circle at 50% 50%, #475569 0%, rgba(59, 76, 202, 0.35) 38%, transparent 72%)',
          }}
        />
      </div>

      {/* Subtle static 48px hairline grid with radial edge vignette */}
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

      {/* Static 3–4% film grain to prevent gradient banding */}
      <svg
        className={cn(
          'absolute inset-0 h-full w-full transform-gpu mix-blend-overlay [backface-visibility:hidden]',
          isDark ? 'opacity-[0.035]' : 'opacity-[0.025]'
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
