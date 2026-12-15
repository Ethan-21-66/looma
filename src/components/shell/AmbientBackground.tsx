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
  const animate = ambientMotion !== false && !reducedMotionOverride;

  const gridLineColor = isDark
    ? 'rgba(255, 255, 255, 0.032)'
    : 'rgba(20, 20, 19, 0.042)';
  const crosshairColor = isDark
    ? 'rgba(243, 242, 238, 0.11)'
    : 'rgba(20, 20, 19, 0.11)';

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
      {/* GPU-composited animated ambient aurora orbs (subtle, never overpowering content) */}
      <div
        className={cn(
          'absolute -top-[22%] -left-[12%] h-[68vh] w-[68vw] transform-gpu rounded-full opacity-100 [backface-visibility:hidden]',
          animate && 'studio-sweep-a'
        )}
        style={{
          background: isDark
            ? 'radial-gradient(circle at 50% 50%, rgba(255, 86, 48, 0.09) 0%, rgba(255, 86, 48, 0.025) 42%, transparent 72%)'
            : 'radial-gradient(circle at 50% 50%, rgba(224, 68, 34, 0.07) 0%, rgba(224, 68, 34, 0.02) 44%, transparent 72%)',
        }}
      />

      <div
        className={cn(
          'absolute -right-[14%] -bottom-[24%] h-[72vh] w-[72vw] transform-gpu rounded-full opacity-100 [backface-visibility:hidden]',
          animate && 'studio-sweep-b'
        )}
        style={{
          background: isDark
            ? 'radial-gradient(circle at 50% 50%, rgba(56, 189, 248, 0.065) 0%, rgba(99, 102, 241, 0.025) 45%, transparent 74%)'
            : 'radial-gradient(circle at 50% 50%, rgba(217, 119, 6, 0.055) 0%, rgba(15, 118, 110, 0.02) 46%, transparent 74%)',
        }}
      />

      <div
        className={cn(
          'absolute top-[28%] left-[32%] h-[46vh] w-[46vw] transform-gpu rounded-full opacity-90 [backface-visibility:hidden]',
          animate && 'studio-sweep-c'
        )}
        style={{
          background: isDark
            ? 'radial-gradient(circle at 50% 50%, rgba(255, 122, 89, 0.045) 0%, transparent 68%)'
            : 'radial-gradient(circle at 50% 50%, rgba(224, 68, 34, 0.04) 0%, transparent 68%)',
        }}
      />

      {/* Subtle Hairline Coordinate Grid (56px x 56px) + Crosshair Ticks */}
      {ambientMotion !== false && (
        <svg
          className={cn(
            'studio-vignette-mask absolute inset-0 h-full w-full',
            animate && 'studio-grid-pulse'
          )}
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
    </div>
  );
}

export const AmbientBackground = memo(AmbientBackgroundImpl);
