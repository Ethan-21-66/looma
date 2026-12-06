'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

export type HeroProviderId =
  | 'gemini'
  | 'groq'
  | 'cohere'
  | 'openrouter'
  | 'kling';

export const HERO_PROVIDERS: ReadonlyArray<{
  id: HeroProviderId;
  label: string;
}> = [
  { id: 'gemini', label: 'GEMINI' },
  { id: 'groq', label: 'GROQ' },
  { id: 'cohere', label: 'COHERE' },
  { id: 'openrouter', label: 'OPENROUTER' },
  { id: 'kling', label: 'KLING' },
] as const;

/**
 * Upper "Loom Head" datum hairline + 5 verified provider harness anchors.
 * Continuous Canvas 2D warp threads descend directly from each anchor's X-coordinate
 * into the Hero Console below and pulse on interactive chip / Preview Route clicks.
 */
export function HeroLoomHead() {
  const [activeProviders, setActiveProviders] = useState<Set<HeroProviderId>>(
    () => new Set()
  );
  const clearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const handleProviderPulse = (event: Event) => {
      const custom = event as CustomEvent<{ providers?: HeroProviderId[] }>;
      const list = custom.detail?.providers;
      if (!Array.isArray(list) || list.length === 0) return;

      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
      setActiveProviders(new Set(list));
      clearTimerRef.current = window.setTimeout(() => {
        setActiveProviders(new Set());
        clearTimerRef.current = null;
      }, 1150);
    };

    window.addEventListener('looma:hero-provider-pulse', handleProviderPulse);
    return () => {
      window.removeEventListener(
        'looma:hero-provider-pulse',
        handleProviderPulse
      );
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  return (
    <div
      data-testid="hero-loom-head"
      aria-label="Verified model providers"
      className="relative w-full max-w-[960px] pt-1 pb-2"
    >
      {/* Full-container 1px datum hairline drawing outward from center (0–280ms) */}
      <div
        aria-hidden="true"
        data-testid="hero-datum-line"
        className="loom-datum-line h-px w-full bg-[var(--border-hairline)]"
      />

      {/* 5 spaced monospace harness anchors aligned to the 5 descending warp threads */}
      <div className="mt-2 grid grid-cols-5 items-start gap-1 sm:gap-4">
        {HERO_PROVIDERS.map((provider, idx) => {
          const active = activeProviders.has(provider.id);
          return (
            <div
              key={provider.id}
              data-provider-anchor={provider.id}
              data-testid={`provider-anchor-${provider.id}`}
              data-active={active ? 'true' : 'false'}
              style={{ ['--anchor-delay' as string]: `${40 + idx * 40}ms` }}
              className="loom-datum-anchor flex flex-col items-center"
            >
              {/* Precision 1px vertical harness tick descending from datum */}
              <span
                aria-hidden="true"
                className={cn(
                  '-mt-2 mb-1.5 block h-2 w-px transition-colors duration-200',
                  active
                    ? 'bg-[var(--accent-primary)]'
                    : 'bg-[var(--border-strong)]'
                )}
              />
              <span
                className={cn(
                  'whitespace-nowrap font-mono text-[10px] font-medium tracking-[0.08em] uppercase transition-colors duration-200 sm:text-[11px] sm:tracking-[0.14em]',
                  active
                    ? 'text-[var(--accent-text)]'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                {provider.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
