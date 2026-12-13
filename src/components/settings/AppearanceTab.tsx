'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { Compass, Moon, Palette, Sun } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  syncThemePreference,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';

const emptySubscribe = () => () => {};

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

export function AppearanceTab() {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    () => false
  );
  const isDark = mounted ? resolvedTheme !== 'light' : true;

  const {
    ambientMotion,
    setAmbientMotion,
    reducedMotionOverride,
    setReducedMotionOverride,
    startFeatureTour,
  } = useWorkspaceStore(
    useShallow((s) => ({
      ambientMotion: s.ambientMotion,
      setAmbientMotion: s.setAmbientMotion,
      reducedMotionOverride: s.reducedMotionOverride,
      setReducedMotionOverride: s.setReducedMotionOverride,
      startFeatureTour: s.startFeatureTour,
    }))
  );

  return (
    <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
      <div className="flex items-center gap-2">
        <Palette className="size-4 text-[var(--accent-primary)]" />
        <h2 className="text-sm font-semibold">
          Appearance &amp; Ambient Motion
        </h2>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTheme('dark');
              syncThemePreference('dark');
            }}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px]',
              isDark
                ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            )}
          >
            <Moon className="size-3.5 text-[var(--accent-primary)]" />
            <span>Obsidian Studio (Dark)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTheme('light');
              syncThemePreference('light');
            }}
            className={cn(
              'inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px]',
              !isDark
                ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            )}
          >
            <Sun className="size-3.5 text-[var(--accent-primary)]" />
            <span>Warm Paper (Light)</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-medium">
                Ambient Background Motion
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {prefersReducedMotion
                  ? 'Paused automatically (OS prefers-reduced-motion)'
                  : 'Hairline coordinate grid behind workspace'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={
                ambientMotion && !prefersReducedMotion && !reducedMotionOverride
              }
              aria-label="Toggle ambient background motion"
              onClick={() => setAmbientMotion(!ambientMotion)}
              className={cn(
                'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                ambientMotion && !prefersReducedMotion && !reducedMotionOverride
                  ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                  : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
              )}
            >
              <span
                className={cn(
                  'inline-block size-4 rounded-full transition-transform',
                  ambientMotion &&
                    !prefersReducedMotion &&
                    !reducedMotionOverride
                    ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                    : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                )}
              />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-xs font-medium">Reduced Motion</div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                Disable animations &amp; smooth scrolling
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(
                reducedMotionOverride || prefersReducedMotion
              )}
              aria-label="Toggle reduced motion"
              onClick={() => setReducedMotionOverride(!reducedMotionOverride)}
              className={cn(
                'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                reducedMotionOverride || prefersReducedMotion
                  ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                  : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
              )}
            >
              <span
                className={cn(
                  'inline-block size-4 rounded-full transition-transform',
                  reducedMotionOverride || prefersReducedMotion
                    ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                    : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                )}
              />
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3.5">
        <div className="space-y-0.5">
          <div className="text-xs font-semibold">Spotlight Feature Tour</div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Reset onboarding progress and walk through Model Routing, Compare Arena, Canvas, and Telemetry.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            router.push('/workspace');
            startFeatureTour(0);
          }}
          className="min-h-[34px] gap-1.5 text-xs"
        >
          <Compass className="size-3.5 text-[var(--accent-primary)]" />
          Replay Spotlight Tour
        </Button>
      </div>
    </section>
  );
}
