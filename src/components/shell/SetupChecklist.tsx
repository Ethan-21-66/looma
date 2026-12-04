'use client';

import Link from 'next/link';
import {
  CheckCircle2,
  Circle,
  Columns2,
  KeyRound,
  Layers,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function SetupChecklist() {
  const {
    setupChecklistDismissed,
    connectedProviders,
    demoPreviewMode,
    setDemoPreviewMode,
    compareVotes,
    messagesByThread,
    artifactsById,
    studioItems,
    dismissSetupChecklist,
    setMode,
    setCanvasOpen,
  } = useWorkspaceStore(
    useShallow((s) => ({
      setupChecklistDismissed: s.setupChecklistDismissed,
      connectedProviders: s.connectedProviders,
      demoPreviewMode: s.demoPreviewMode,
      setDemoPreviewMode: s.setDemoPreviewMode,
      compareVotes: s.compareVotes,
      messagesByThread: s.messagesByThread,
      artifactsById: s.artifactsById,
      studioItems: s.studioItems,
      dismissSetupChecklist: s.dismissSetupChecklist,
      setMode: s.setMode,
      setCanvasOpen: s.setCanvasOpen,
    }))
  );

  if (setupChecklistDismissed) return null;

  const hasKey = connectedProviders.length > 0;
  const hasComparison =
    Object.keys(compareVotes ?? {}).length > 0 ||
    Object.values(messagesByThread).some((list) =>
      list.some((m) => Boolean(m.compareGroupId))
    );
  const hasCanvas = Object.keys(artifactsById).length > 0;
  const hasStudio = studioItems.length > 0;

  const steps = [
    {
      id: 'key',
      label: 'Add API key (BYOK)',
      done: hasKey,
      href: '/settings?tab=keys',
      icon: KeyRound,
    },
    {
      id: 'compare',
      label: 'Run a comparison',
      done: hasComparison,
      onClick: () => setMode('compare'),
      icon: Columns2,
    },
    {
      id: 'canvas',
      label: 'Try Living Canvas',
      done: hasCanvas,
      onClick: () => setCanvasOpen(true),
      icon: Layers,
    },
    {
      id: 'studio',
      label: 'Try Kling Studio',
      done: hasStudio,
      href: '/studio',
      icon: Video,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;

  return (
    <section
      aria-label="Setup checklist"
      className="mx-auto mt-5 w-full max-w-2xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 p-3.5 text-left"
    >
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
          <Sparkles className="size-3.5 text-[var(--accent-primary)]" />
          <span>
            Quick Setup ({completedCount}/{steps.length})
          </span>
        </div>
        <div className="flex items-center gap-2">
          {!hasKey && (
            <button
              type="button"
              aria-pressed={demoPreviewMode}
              onClick={() => setDemoPreviewMode(!demoPreviewMode)}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors',
                demoPreviewMode
                  ? 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              {demoPreviewMode ? 'Demo Preview: On' : 'Try Demo Preview'}
            </button>
          )}
          <button
            type="button"
            onClick={dismissSetupChecklist}
            aria-label="Dismiss setup checklist"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:min-h-[28px] sm:min-w-[28px]"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((step) => {
          const inner = (
            <div
              className={cn(
                'flex min-h-[44px] items-center gap-2 rounded-xl border px-2.5 py-2 text-xs transition-colors',
                step.done
                  ? 'border-[var(--status-live)]/30 bg-[var(--status-live)]/8 text-[var(--text-secondary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 text-[var(--text-primary)] hover:border-[var(--border-strong)]'
              )}
            >
              {step.done ? (
                <CheckCircle2 className="size-3.5 shrink-0 text-[var(--status-live)]" />
              ) : (
                <Circle className="size-3.5 shrink-0 text-[var(--text-muted)]" />
              )}
              <span className={cn('truncate', step.done && 'line-through')}>
                {step.label}
              </span>
            </div>
          );

          return step.href ? (
            <Link key={step.id} href={step.href}>
              {inner}
            </Link>
          ) : (
            <button
              key={step.id}
              type="button"
              onClick={step.onClick}
              className="text-left"
            >
              {inner}
            </button>
          );
        })}
      </div>
    </section>
  );
}
