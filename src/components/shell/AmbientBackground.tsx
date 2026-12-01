'use client';

import { useEffect } from 'react';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { AppearanceAccent } from '@/types/ai';

const ACCENT_ORB_COLORS: Record<
  AppearanceAccent,
  { orbA: string; orbB: string; orbC: string }
> = {
  'indigo-nebula': {
    orbA: 'bg-indigo-500/18 dark:bg-indigo-500/20',
    orbB: 'bg-emerald-500/12 dark:bg-emerald-500/15',
    orbC: 'bg-sky-500/10 dark:bg-sky-500/12',
  },
  'emerald-matrix': {
    orbA: 'bg-emerald-500/18 dark:bg-emerald-500/20',
    orbB: 'bg-teal-500/14 dark:bg-teal-500/15',
    orbC: 'bg-lime-500/10 dark:bg-lime-500/10',
  },
  'sunset-amber': {
    orbA: 'bg-amber-500/18 dark:bg-amber-500/20',
    orbB: 'bg-rose-500/14 dark:bg-rose-500/14',
    orbC: 'bg-orange-500/10 dark:bg-orange-500/12',
  },
  'monochrome-pro': {
    orbA: 'bg-slate-400/12 dark:bg-slate-400/10',
    orbB: 'bg-zinc-500/10 dark:bg-zinc-500/10',
    orbC: 'bg-slate-600/8 dark:bg-slate-600/8',
  },
};

export function AmbientBackground() {
  const { ambientMotion, accentPreset } = useWorkspaceStore();
  const palette =
    ACCENT_ORB_COLORS[accentPreset] ?? ACCENT_ORB_COLORS['indigo-nebula'];

  useEffect(() => {
    if (accentPreset === 'indigo-nebula') {
      document.documentElement.removeAttribute('data-accent');
    } else {
      document.documentElement.setAttribute('data-accent', accentPreset);
    }
  }, [accentPreset]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      {/* Subtle architectural dot grid */}
      <div className="looma-dot-grid absolute inset-0 opacity-25 dark:opacity-20" />

      {/* GPU-accelerated radial ambient orbs */}
      <div
        className={cn(
          'absolute -top-32 -left-24 h-[440px] w-[440px] rounded-full blur-[110px]',
          ambientMotion && 'looma-orb-a',
          palette.orbA
        )}
      />
      <div
        className={cn(
          'absolute top-1/3 -right-28 h-[420px] w-[420px] rounded-full blur-[120px]',
          ambientMotion && 'looma-orb-b',
          palette.orbB
        )}
      />
      <div
        className={cn(
          'absolute -bottom-36 left-1/3 h-[380px] w-[380px] rounded-full blur-[120px]',
          ambientMotion && 'looma-orb-c',
          palette.orbC
        )}
      />
    </div>
  );
}
