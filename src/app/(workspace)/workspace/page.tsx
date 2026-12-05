'use client';

import { useEffect } from 'react';
import {
  ArrowLeftRight,
  Columns2,
  EyeOff,
  Globe,
  PanelRight,
  Scale,
} from 'lucide-react';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';
import { SetupChecklist } from '@/components/shell/SetupChecklist';
import {
  parseWorkspaceLaunchIntent,
  readPendingLaunchIntent,
  savePendingLaunchIntent,
} from '@/lib/showcase/launch-intent';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STARTER_PILLS = [
  {
    id: 'compare-design',
    label: 'Compare Gemini 4 Hydrogen vs 3.5 Flash on system design',
    glyph: ArrowLeftRight,
    prompt:
      '/compare Compare Gemini 4 Hydrogen vs Gemini 3.5 Flash on designing a resilient multi-tenant streaming backend.',
    mode: 'compare' as const,
    openCanvas: false,
    enableSearch: false,
  },
  {
    id: 'canvas-dashboard',
    label: 'Prototype an interactive dashboard in Canvas',
    glyph: PanelRight,
    prompt:
      '/canvas Prototype a clean, interactive telemetry dashboard widget in HTML/CSS/JS.',
    mode: 'chat' as const,
    openCanvas: true,
    enableSearch: false,
  },
  {
    id: 'web-brief',
    label: 'Synthesize a live web brief with citations',
    glyph: Globe,
    prompt:
      'Synthesize a concise web-grounded brief with citations on current multimodal frontier benchmarks.',
    mode: 'chat' as const,
    openCanvas: false,
    enableSearch: true,
  },
];

const COMPARE_STARTERS = [
  {
    id: 'cmp-arch',
    lineupId: 'preset-coding-trio',
    label: 'Coding Trio: PostgreSQL vs DynamoDB for multi-region writes',
    prompt:
      'Compare PostgreSQL with logical replication vs DynamoDB Global Tables for multi-region writes, latency, and cost.',
  },
  {
    id: 'cmp-fast',
    lineupId: 'preset-cheap-fast',
    label: 'Cheap & Fast: Refactor this TypeScript retry helper',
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
  } = useWorkspaceStore();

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
    <div className="flex flex-1 flex-col justify-between px-4 py-3 sm:px-8 sm:py-5">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center py-3 text-center sm:py-5">
        {mode === 'compare' ? (
          <>
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-medium tracking-wider uppercase text-[var(--text-secondary)]">
              <Columns2 className="size-3 text-[var(--accent-primary)]" />
              <span>SPLIT ARENA · UP TO 4 MODELS IN PARALLEL</span>
            </div>

            <h1 className="mt-3.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              Benchmark {compareModels.length} models side-by-side
            </h1>

            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Stream parallel responses, mask model identities with Blind Mode,
              inspect line-by-line diffs, score with Judge Model, and synthesize
              the consensus answer.
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <EyeOff className="size-3 text-[var(--accent-primary)]" />
                Blind A/B/C/D Voting
              </span>
              <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5">
                <Scale className="size-3 text-[var(--accent-primary)]" />
                AI Judge Scoring
              </span>
            </div>

            <div className="mt-4 flex max-w-2xl flex-wrap items-center justify-center gap-2">
              {COMPARE_STARTERS.map((starter) => (
                <button
                  key={starter.id}
                  type="button"
                  onClick={() => {
                    applyCompareLineup(starter.lineupId);
                    setDraft('new', starter.prompt);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-all hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-0"
                >
                  <Columns2 className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                  <span>{starter.label}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            {/* Monospaced Studio Eyebrow Badge */}
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1 font-mono text-[11px] font-medium tracking-wider uppercase text-[var(--text-secondary)]">
              <span
                className="size-1.5 rounded-full"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              />
              <span>LOOMA STUDIO · MULTI-MODEL WORKSPACE</span>
            </div>

            {/* Crisp Editorial Headline */}
            <h1 className="mt-3.5 text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-4xl">
              What are we building today?
            </h1>

            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Route across frontier models, benchmark responses side-by-side, and
              shape live artifacts in one workspace.
            </p>

            {/* 3 Horizontal Tactile Starter Pills */}
            <div className="mt-5 flex max-w-2xl flex-wrap items-center justify-center gap-2">
              {STARTER_PILLS.map((pill) => {
                const Icon = pill.glyph;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => handleStarterClick(pill)}
                    className="group inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-0"
                  >
                    <Icon
                      className="size-3.5 shrink-0 text-[var(--accent-primary)] transition-transform duration-150 group-hover:scale-105"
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

      {/* Floating Dock Composer */}
      <div className="pt-2">
        <UnifiedComposer threadKey="new" />
      </div>
    </div>
  );
}
