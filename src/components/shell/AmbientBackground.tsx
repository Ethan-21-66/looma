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

  return (
    <div
      aria-hidden="true"
      data-testid="ambient-mesh"
      data-theme-mesh={isDark ? 'dark' : 'light'}
      className={cn(
        'pointer-events-none fixed inset-0 -z-10 overflow-hidden transition-colors duration-300',
        isDark ? 'bg-[#090B10]' : 'bg-[#F8FAFC]'
      )}
    >
      {isDark ? (
        <>
          {/* Dark Mode: Deep obsidian + subtle architectural grid + luminous indigo/violet/cyan orbs */}
          <div className="looma-mesh-grid-dark absolute inset-0 opacity-70" />
          <div
            className={cn(
              'absolute -top-36 -left-24 h-[460px] w-[460px] rounded-full bg-indigo-500/22 blur-[120px]',
              ambientMotion && 'looma-orb-a'
            )}
          />
          <div
            className={cn(
              'absolute top-1/4 -right-28 h-[440px] w-[440px] rounded-full bg-violet-500/18 blur-[125px]',
              ambientMotion && 'looma-orb-b'
            )}
          />
          <div
            className={cn(
              'absolute -bottom-36 left-1/3 h-[400px] w-[400px] rounded-full bg-cyan-500/16 blur-[120px]',
              ambientMotion && 'looma-orb-c'
            )}
          />
        </>
      ) : (
        <>
          {/* Light Mode: Crisp alabaster + subtle dot-grid + pastel sky-blue/lavender/mint orbs */}
          <div className="looma-mesh-grid-light absolute inset-0 opacity-80" />
          <div
            className={cn(
              'absolute -top-32 -left-24 h-[460px] w-[460px] rounded-full bg-sky-300/35 blur-[110px]',
              ambientMotion && 'looma-orb-a'
            )}
          />
          <div
            className={cn(
              'absolute top-1/4 -right-28 h-[440px] w-[440px] rounded-full bg-violet-300/30 blur-[115px]',
              ambientMotion && 'looma-orb-b'
            )}
          />
          <div
            className={cn(
              'absolute -bottom-36 left-1/3 h-[400px] w-[400px] rounded-full bg-emerald-300/28 blur-[115px]',
              ambientMotion && 'looma-orb-c'
            )}
          />
        </>
      )}
    </div>
  );
}
