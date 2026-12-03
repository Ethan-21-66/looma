'use client';

import { useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const emptySubscribe = () => () => {};

export function AmbientBackground() {
  const { ambientMotion } = useWorkspaceStore();
  const { resolvedTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme !== 'light' : true;
  const animateMesh = ambientMotion !== false;

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-mesh"
      data-theme-mesh={isDark ? 'dark' : 'light'}
      className={cn(
        'pointer-events-none fixed inset-0 z-0 overflow-hidden transition-colors duration-300',
        isDark ? 'bg-[#080A0F]' : 'bg-[#F8FAFC]'
      )}
    >
      {isDark ? (
        <>
          {/* Dark Mode: Deep obsidian base + 4 aurora mesh blobs + radial-masked 1px dot grid */}
          <div
            className={cn(
              'absolute -top-40 -left-24 h-[520px] w-[520px] rounded-full bg-[#4F46E5]/28 blur-[110px]',
              animateMesh && 'looma-orb-1'
            )}
          />
          <div
            className={cn(
              'absolute top-[18%] -right-28 h-[500px] w-[500px] rounded-full bg-[#7C3AED]/24 blur-[110px]',
              animateMesh && 'looma-orb-2'
            )}
          />
          <div
            className={cn(
              'absolute -bottom-36 left-[24%] h-[480px] w-[480px] rounded-full bg-[#06B6D4]/20 blur-[110px]',
              animateMesh && 'looma-orb-3'
            )}
          />
          <div
            className={cn(
              'absolute bottom-[12%] right-[22%] h-[420px] w-[420px] rounded-full bg-[#2563EB]/22 blur-[110px]',
              animateMesh && 'looma-orb-4'
            )}
          />
          <div className="looma-mesh-grid-dark absolute inset-0" />
        </>
      ) : (
        <>
          {/* Light Mode: Crisp alabaster base + 4 luminous pastel mesh blobs + radial-masked 1px slate dot grid */}
          <div
            className={cn(
              'absolute -top-40 -left-24 h-[520px] w-[520px] rounded-full bg-[#BAE6FD]/65 blur-[110px]',
              animateMesh && 'looma-orb-1'
            )}
          />
          <div
            className={cn(
              'absolute top-[16%] -right-28 h-[500px] w-[500px] rounded-full bg-[#C7D2FE]/60 blur-[110px]',
              animateMesh && 'looma-orb-2'
            )}
          />
          <div
            className={cn(
              'absolute -bottom-36 left-[22%] h-[480px] w-[480px] rounded-full bg-[#A7F3D0]/50 blur-[110px]',
              animateMesh && 'looma-orb-3'
            )}
          />
          <div
            className={cn(
              'absolute bottom-[10%] right-[20%] h-[440px] w-[440px] rounded-full bg-[#DDD6FE]/55 blur-[110px]',
              animateMesh && 'looma-orb-4'
            )}
          />
          <div className="looma-mesh-grid-light absolute inset-0" />
        </>
      )}
    </div>
  );
}
