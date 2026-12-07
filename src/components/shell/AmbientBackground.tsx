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
  const showGrid = ambientMotion !== false && !reducedMotionOverride;

  const gridLineColor = isDark
    ? 'rgba(255, 255, 255, 0.032)'
    : 'rgba(20, 20, 19, 0.042)';
  const crosshairColor = isDark
    ? 'rgba(243, 242, 238, 0.12)'
    : 'rgba(20, 20, 19, 0.12)';

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-mesh"
      data-theme-mesh={isDark ? 'dark' : 'light'}
      className={cn(
        'pointer-events-none fixed inset-0 z-0 overflow-hidden contain-strict transition-colors duration-200',
        isDark ? 'bg-[#0A0B0D]' : 'bg-[#F6F5F0]'
      )}
    >
      {/* Hairline Coordinate Grid (56px x 56px) + Crosshair Ticks — zero gradient glow blobs */}
      {showGrid && (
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
      )}

      {/* Subtle Physical Paper Grain */}
      <div className="studio-paper-grain absolute inset-0" />
    </div>
  );
}

export const AmbientBackground = memo(AmbientBackgroundImpl);
