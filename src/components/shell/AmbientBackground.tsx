'use client';

import { memo, useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const emptySubscribe = () => () => {};

function AmbientBackgroundImpl() {
  const ambientMotion = useWorkspaceStore((s) => s.ambientMotion);
  const reducedMotionOverride = useWorkspaceStore(
    (s) => s.reducedMotionOverride
  );
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme !== 'light' : true;
  const animateMesh = ambientMotion !== false && !reducedMotionOverride;

  const gridLineColor = isDark
    ? 'rgba(255, 255, 255, 0.035)'
    : 'rgba(20, 20, 19, 0.045)';
  const crosshairColor = isDark
    ? 'rgba(243, 242, 238, 0.14)'
    : 'rgba(20, 20, 19, 0.14)';

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-mesh"
      data-theme-mesh={isDark ? 'dark' : 'light'}
      className={cn(
        'pointer-events-none fixed inset-0 z-0 overflow-hidden contain-strict transition-colors duration-300',
        isDark ? 'bg-[#0A0B0D]' : 'bg-[#F6F5F0]'
      )}
    >
      {/* Layer 1: Hairline Coordinate Grid (56px x 56px) + Crosshair Ticks + Radial Vignette */}
      <svg
        className="studio-vignette-mask absolute inset-0 h-full w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="studio-coord-grid"
            width="56"
            height="56"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 56 0 L 0 0 0 56"
              fill="none"
              stroke={gridLineColor}
              strokeWidth="1"
            />
            <path
              d="M 56 0 L 56 3 M 56 0 L 53 0 M 0 0 L 3 0 M 0 0 L 0 3"
              fill="none"
              stroke={crosshairColor}
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#studio-coord-grid)" />
      </svg>

      {/* Layer 2: Pre-softened radial gradients animated strictly via GPU translate3d */}
      <div
        className={cn(
          'absolute -top-[18%] -left-[12%] h-[78vh] w-[72vw] transform-gpu',
          animateMesh && 'studio-sweep-a'
        )}
        style={{
          background:
            'radial-gradient(ellipse 65% 58% at 38% 36%, rgba(224, 68, 34, 0.045) 0%, transparent 72%)',
        }}
      />
      <div
        className={cn(
          'absolute -right-[14%] -bottom-[20%] h-[82vh] w-[76vw] transform-gpu',
          animateMesh && 'studio-sweep-b'
        )}
        style={{
          background:
            'radial-gradient(ellipse 68% 60% at 62% 62%, rgba(148, 163, 184, 0.06) 0%, transparent 74%)',
        }}
      />

      {/* Layer 3: Subtle Physical Paper / Film Grain Overlay */}
      <div className="studio-paper-grain absolute inset-0" />
    </div>
  );
}

export const AmbientBackground = memo(AmbientBackgroundImpl);
