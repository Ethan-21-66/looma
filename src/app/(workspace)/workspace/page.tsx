'use client';

import { useEffect } from 'react';
import {
  ArrowLeftRight,
  Code2,
  Columns2,
  PanelRight,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { SetupChecklist } from '@/components/shell/SetupChecklist';
import {
  parseWorkspaceLaunchIntent,
  readPendingLaunchIntent,
  savePendingLaunchIntent,
} from '@/lib/showcase/launch-intent';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STARTER_PILLS = [
  {
    id: 'rate-limit-ts',
    label: 'Design a rate-limiting architecture in TypeScript',
    glyph: Code2,
    prompt:
      'Design a production-ready sliding-window rate-limiting architecture in TypeScript with Redis fallback and clear tradeoffs.',
    mode: 'chat' as const,
    openCanvas: false,
    enableSearch: false,
  },
  {
    id: 'compare-api',
    label: 'Compare REST vs GraphQL for a high-traffic API',
    glyph: ArrowLeftRight,
    prompt:
      '/compare Compare REST vs GraphQL for a high-traffic multi-tenant API covering caching, latency, schema evolution, and operational cost.',
    mode: 'compare' as const,
    openCanvas: false,
    enableSearch: false,
  },
  {
    id: 'canvas-pricing',
    label: 'Build an interactive pricing calculator in Canvas',
    glyph: PanelRight,
    prompt:
      '/canvas Build a clean, interactive SaaS pricing calculator in HTML/CSS/JS with seat sliders, annual billing toggle, and live totals.',
    mode: 'chat' as const,
    openCanvas: true,
    enableSearch: false,
  },
];

const COMPARE_STARTERS = [
  {
    id: 'cmp-arch',
    lineupId: 'preset-coding-trio',
    label: 'PostgreSQL vs DynamoDB for multi-region writes',
    prompt:
      'Compare PostgreSQL with logical replication vs DynamoDB Global Tables for multi-region writes, latency, and cost.',
  },
  {
    id: 'cmp-fast',
    lineupId: 'preset-cheap-fast',
    label: 'Write a zero-dependency TypeScript retry helper',
    prompt:
      'Write a minimal, zero-dependency TypeScript exponential backoff retry helper with AbortSignal support.',
  },
];

export default function WorkspaceHomePage() {
  const {
    mode,
    compareModels,
    hasCompletedOnboarding,
    applyCompareLineup,
    setDraft,
    setMode,
    setCanvasOpen,
    setTavilyEnabled,
    startFeatureTour,
  } = useWorkspaceStore(
    useShallow((s) => ({
      mode: s.mode,
      compareModels: s.compareModels,
      hasCompletedOnboarding: s.hasCompletedOnboarding,
      applyCompareLineup: s.applyCompareLineup,
      setDraft: s.setDraft,
      setMode: s.setMode,
      setCanvasOpen: s.setCanvasOpen,
      setTavilyEnabled: s.setTavilyEnabled,
      startFeatureTour: s.startFeatureTour,
    }))
  );

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlIntent = parseWorkspaceLaunchIntent(window.location.search);
      const intent = urlIntent ?? readPendingLaunchIntent();

      if (intent) {
        // Persist across potential Clerk sign-in redirects; strictly prefill-only (never auto-send)
        if (urlIntent && urlIntent.fromShowcase) {
          savePendingLaunchIntent(urlIntent);
        }
        if (intent.mode === 'compare') {
          setMode('compare');
        } else if (intent.mode === 'chat' || intent.mode === 'canvas') {
          setMode('chat');
        }
        if (intent.openCanvas) {
          setCanvasOpen(true);
        }
        if (intent.prompt) {
          setDraft('new', intent.prompt);
        }
        if (intent.startTour) {
          const timer = setTimeout(() => startFeatureTour(0), 220);
          return () => clearTimeout(timer);
        }
      }
    }

    if (!hasCompletedOnboarding) {
      const timer = setTimeout(() => startFeatureTour(0), 300);
      return () => clearTimeout(timer);
    }
  }, [
    hasCompletedOnboarding,
    setCanvasOpen,
    setDraft,
    setMode,
    startFeatureTour,
  ]);

  const handleStarterClick = (pill: (typeof STARTER_PILLS)[number]) => {
    setMode(pill.mode);
    setDraft('new', pill.prompt);
    if (pill.openCanvas) {
      setCanvasOpen(true);
    }
    if (pill.enableSearch) {
      setTavilyEnabled(true);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain px-4 py-4 sm:px-8 sm:py-6">
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center py-4 text-center sm:py-6">
          {mode === 'compare' ? (
            <>
              <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
                SPLIT ARENA · UP TO 4 MODELS
              </p>

              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
                Compare {compareModels.length} models side by side.
              </h1>

              <p className="mt-2.5 max-w-lg text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
                Run one prompt across parallel lanes with Blind Mode, line diffs,
                and optional AI Judge scoring.
              </p>

              <div className="mt-6 flex max-w-2xl flex-wrap items-center justify-center gap-2">
                {COMPARE_STARTERS.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => {
                      applyCompareLineup(starter.lineupId);
                      setDraft('new', starter.prompt);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[38px]"
                  >
                    <Columns2 className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                    <span>{starter.label}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="flex size-10 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-xs">
                <LoomaMark className="size-5" />
              </div>

              <h1 className="mt-4 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
                How can Looma help?
              </h1>

              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--text-secondary)]">
                Ask a question, compare models side by side, or build in Canvas.
              </p>

              <div className="mt-6 flex max-w-2xl flex-wrap items-center justify-center gap-2">
                {STARTER_PILLS.map((pill) => {
                  const Icon = pill.glyph;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => handleStarterClick(pill)}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[38px]"
                    >
                      <Icon
                        className="size-3.5 shrink-0 text-[var(--accent-primary)]"
                        strokeWidth={1.75}
                      />
                      <span>{pill.label}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <SetupChecklist />
        </div>
      </div>

      {/* Pinned Composer Dock */}
      <div
        data-testid="composer-dock"
        className="relative z-20 shrink-0 border-t border-[var(--border-hairline)]/60 bg-[var(--bg-canvas)]/90 px-4 pb-4 pt-2 backdrop-blur-md sm:px-6 sm:pb-5"
      >
        <UnifiedComposer threadKey="new" />
      </div>
    </div>
  );
}
