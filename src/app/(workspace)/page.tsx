'use client';

import { useEffect } from 'react';
import { ArrowLeftRight, Globe, PanelRight } from 'lucide-react';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STARTER_PILLS = [
  {
    id: 'compare-design',
    label: 'Compare Gemini 4 vs Claude 5.5 on system design',
    glyph: ArrowLeftRight,
    prompt:
      '/compare Compare Gemini 4 Hydrogen vs Claude Sonnet 5.5 on designing a resilient multi-tenant streaming backend.',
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

export default function NewThreadPage() {
  const {
    hasCompletedOnboarding,
    setDraft,
    setMode,
    setCanvasOpen,
    setTavilyEnabled,
    startFeatureTour,
  } = useWorkspaceStore();

  useEffect(() => {
    if (!hasCompletedOnboarding) {
      const timer = setTimeout(() => startFeatureTour(0), 300);
      return () => clearTimeout(timer);
    }
  }, [hasCompletedOnboarding, startFeatureTour]);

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
                className="group inline-flex items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] transition-all duration-150 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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
      </div>

      {/* Floating Dock Composer */}
      <div className="pt-2">
        <UnifiedComposer threadKey="new" />
      </div>
    </div>
  );
}
