'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Columns2,
  CornerDownLeft,
  Cpu,
  PanelRight,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  buildWorkspaceLaunchUrl,
  MAX_SHOWCASE_PROMPT_LENGTH,
} from '@/lib/showcase/launch-intent';
import {
  countSegmentsChars,
  sliceStreamSegments,
  type StreamSegment,
} from '@/lib/showcase/stream-tokens';
import { cn } from '@/lib/utils';
import { TokenizedSegments } from './TokenizedStreamView';

const SIMULATION_DURATION_MS = 2500;

interface SimulatedRouteResult {
  intent: string;
  surface: string;
  targetModels: string[];
  fallbackChain: string;
  modeParam: 'chat' | 'compare';
  openCanvas: boolean;
  simLatencyMs: number;
  simTokens: number;
  previewSegments: StreamSegment[];
}

const SUGGESTION_CHIPS = [
  {
    id: 'compare-queue',
    label: 'Compare models on a multi-tenant queue',
    prompt:
      'Compare Gemini 4 Hydrogen vs GPT-OSS 120B on designing a multi-tenant SSE streaming queue with backpressure.',
  },
  {
    id: 'canvas-widget',
    label: 'Build a telemetry widget in Living Canvas',
    prompt:
      'Build a sandboxed HTML telemetry widget showing per-model token throughput and cost breakdown in Living Canvas.',
  },
  {
    id: 'fast-rls',
    label: 'Audit a Postgres RLS policy fast',
    prompt:
      'Draft a concise Postgres Row-Level Security audit checklist for multi-tenant workspace threads and BYOK keys.',
  },
] as const;

function classifySimulatedPrompt(input: string): SimulatedRouteResult {
  const lower = input.toLowerCase();

  if (/\b(compare|vs\.?|versus|benchmark|arena|side-by-side)\b/.test(lower)) {
    return {
      intent: 'MULTI-MODEL COMPARISON',
      surface: 'Split Arena',
      targetModels: ['gemini-4-hydrogen', 'openai/gpt-oss-120b'],
      fallbackChain: 'gemini-3.5-flash → command-a-03-2025',
      modeParam: 'compare',
      openCanvas: false,
      simLatencyMs: 38,
      simTokens: 54,
      previewSegments: [
        { text: 'Parallel streams armed across 2 panes. ', style: 'plain' },
        { text: 'Lane A', style: 'bold' },
        { text: ' (', style: 'plain' },
        { text: 'gemini-4-hydrogen', style: 'code' },
        {
          text: ') structures bounded channel backpressure with per-tenant leases; ',
          style: 'plain',
        },
        { text: 'Lane B', style: 'bold' },
        { text: ' (', style: 'plain' },
        { text: 'openai/gpt-oss-120b', style: 'code' },
        {
          text: ') contrasts token-bucket admission with SSE heartbeat pings. Blind voting and AI Judge scoring unlock once both streams finish.',
          style: 'plain',
        },
      ],
    };
  }

  if (
    /\b(canvas|widget|dashboard|html|react|ui|chart|diagram|prototype)\b/.test(
      lower
    )
  ) {
    return {
      intent: 'INTERACTIVE ARTIFACT',
      surface: 'Living Canvas',
      targetModels: ['gemini-4-hydrogen'],
      fallbackChain: 'gemini-3.5-flash → qwen/qwen3.8-27b',
      modeParam: 'chat',
      openCanvas: true,
      simLatencyMs: 44,
      simTokens: 41,
      previewSegments: [
        { text: 'Routing to ', style: 'plain' },
        { text: 'gemini-4-hydrogen', style: 'code' },
        { text: ' with ', style: 'plain' },
        { text: 'Living Canvas', style: 'bold' },
        {
          text: ' drawer open. Generating a self-contained HTML/CSS telemetry card inside sandboxed iframe CSP isolation with versioned snapshots and one-click export.',
          style: 'plain',
        },
      ],
    };
  }

  return {
    intent: 'FAST TECHNICAL SYNTHESIS',
    surface: 'Auto-Route Console',
    targetModels: ['gemini-3.5-flash'],
    fallbackChain: 'gemini-4-hydrogen → openai/gpt-oss-20b',
    modeParam: 'chat',
    openCanvas: false,
    simLatencyMs: 29,
    simTokens: 36,
    previewSegments: [
      { text: '1. Enforce ', style: 'plain' },
      { text: 'TO authenticated', style: 'code' },
      { text: ' policies on every user table using ', style: 'plain' },
      { text: 'requesting_user_id()', style: 'code' },
      { text: '.  2. Revoke ', style: 'plain' },
      { text: 'anon EXECUTE', style: 'code' },
      {
        text: ' on security-definer RPCs.  3. Verify cross-tenant isolation with a negative User-B read/update/delete probe before deploy.',
        style: 'plain',
      },
    ],
  };
}

export function ShowcaseHeroDemo() {
  const [prompt, setPrompt] = useState<string>(SUGGESTION_CHIPS[0].prompt);
  const [activePrompt, setActivePrompt] = useState<string>(
    SUGGESTION_CHIPS[0].prompt
  );
  const [progress, setProgress] = useState<number>(0);
  const [runCounter, setRunCounter] = useState<number>(0);
  const rafRef = useRef<number | null>(null);

  const routeResult = useMemo(
    () => classifySimulatedPrompt(activePrompt),
    [activePrompt]
  );

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.dataset.reducedMotion === 'true');
    const saveData =
      typeof navigator !== 'undefined' &&
      Boolean(
        (navigator as Navigator & { connection?: { saveData?: boolean } })
          .connection?.saveData
      );

    if (reduced || saveData) {
      const id = window.setTimeout(() => setProgress(1), 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    const startMs = performance.now();
    const initId = window.setTimeout(() => {
      if (!cancelled) setProgress(0);
    }, 0);

    const tick = (now: number) => {
      if (cancelled) return;
      const elapsed = now - startMs;
      const next = Math.min(1, elapsed / SIMULATION_DURATION_MS);
      setProgress(next);
      if (next < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, [routeResult, runCounter]);

  const handleRunSimulation = (nextPrompt?: string) => {
    const candidate = (nextPrompt ?? prompt).trim();
    if (!candidate) return;
    setPrompt(candidate);
    setActivePrompt(candidate);
    setRunCounter((c) => c + 1);
  };

  const isComplete = progress >= 1;
  const totalChars = countSegmentsChars(routeResult.previewSegments);
  const visibleChars = Math.round(totalChars * progress);
  const visibleSegments = useMemo(
    () => sliceStreamSegments(routeResult.previewSegments, visibleChars),
    [routeResult.previewSegments, visibleChars]
  );
  const fullPlainText = useMemo(
    () => routeResult.previewSegments.map((s) => s.text).join(''),
    [routeResult.previewSegments]
  );

  // Ticking telemetry in tabular-nums (0 -> target during the 2.5s run)
  const simLatencyNow = Math.round(
    routeResult.simLatencyMs * Math.min(1, progress * 2.2)
  );
  const simTokensNow = Math.round(routeResult.simTokens * progress);

  // Always prefills only (never auto-sends) via validated launch contract
  const workspaceHref = buildWorkspaceLaunchUrl({
    mode: routeResult.openCanvas ? 'canvas' : routeResult.modeParam,
    prompt: activePrompt,
    from: 'showcase',
  });

  const modelsLabel = routeResult.targetModels.join(' × ');

  return (
    <section
      aria-label="Interactive prompt-to-route preview"
      className="mx-auto mt-10 w-full max-w-3xl text-left"
    >
      <div
        data-theme-surface
        className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_14px_40px_-16px_rgba(0,0,0,0.28)]"
      >
        {/* Console Header Bar — ONE SIMULATED DEMO badge */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2">
          <div className="flex items-center gap-2 font-mono text-[10.5px] font-medium tracking-wider uppercase text-[var(--text-secondary)]">
            <Cpu className="size-3.5 text-[var(--accent-primary)]" />
            <span>PROMPT-TO-ROUTE PREVIEW</span>
          </div>
          <span
            data-testid="simulated-demo-badge"
            className="inline-flex items-center gap-1.5 rounded border border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase text-[var(--accent-text)]"
          >
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-[var(--accent-primary)]"
            />
            SIMULATED DEMO
          </span>
        </div>

        {/* Prompt Input Row */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleRunSimulation();
          }}
          className="border-b border-[var(--border-hairline)] p-3 sm:p-4"
        >
          <label htmlFor="showcase-route-input" className="sr-only">
            Enter a prompt to preview Looma routing
          </label>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              id="showcase-route-input"
              type="text"
              maxLength={MAX_SHOWCASE_PROMPT_LENGTH}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              title={prompt}
              placeholder="Ask anything to preview how Looma routes models..."
              className="h-10 w-full min-w-0 overflow-hidden text-ellipsis rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] pr-3.5 pl-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none sm:flex-1"
            />
            <button
              type="submit"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-fill-strong)] px-4 text-xs font-semibold text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-fill-strong-hover)]"
            >
              <span>Preview Route</span>
              <CornerDownLeft className="size-3.5" />
            </button>
          </div>

          {/* 3 Suggestion Chips */}
          <div
            aria-label="Prompt suggestions"
            className="mt-3 flex flex-wrap items-center gap-1.5"
          >
            {SUGGESTION_CHIPS.map((chip) => {
              const selected = activePrompt === chip.prompt;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleRunSimulation(chip.prompt)}
                  className={cn(
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors',
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <Sparkles className="size-3 shrink-0 text-[var(--accent-primary)]" />
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>
        </form>

        {/* Route Decision & Pre-Tokenized Stream Preview */}
        <div className="space-y-3 bg-[var(--bg-surface)] p-3.5 sm:p-4">
          <div className="grid items-stretch gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)_minmax(0,1fr)]">
            <div className="flex h-full flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                1 · Intent &amp; Surface
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                {routeResult.modeParam === 'compare' ? (
                  <Columns2 className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                ) : routeResult.openCanvas ? (
                  <PanelRight className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                ) : (
                  <Zap className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                )}
                <span>{routeResult.surface}</span>
              </div>
              <div className="mt-1 font-mono text-[10px] text-[var(--text-muted)]">
                {routeResult.intent}
              </div>
            </div>

            <div className="flex h-full flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                2 · Target Model{routeResult.targetModels.length > 1 ? 's' : ''}
              </div>
              <div
                title={modelsLabel}
                className="mt-1.5 break-words font-mono text-xs leading-snug font-semibold text-[var(--text-primary)]"
              >
                {modelsLabel}
              </div>
              <div
                title={`fallback: ${routeResult.fallbackChain}`}
                className="mt-1 break-words font-mono text-[10px] leading-snug text-[var(--text-muted)]"
              >
                fallback: {routeResult.fallbackChain}
              </div>
            </div>

            <div className="flex h-full flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                3 · Route Telemetry
              </div>
              <div
                data-testid="simulated-telemetry-latency"
                className="mt-1.5 font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]"
              >
                {simLatencyNow}ms
              </div>
              <div
                data-testid="simulated-telemetry-tokens"
                className="mt-1 flex flex-wrap items-center gap-x-1 font-mono text-[10px] tabular-nums text-[var(--text-muted)]"
              >
                <span className="whitespace-nowrap">~{simTokensNow} tok</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">0 billed</span>
              </div>
            </div>
          </div>

          {/* Stream Output Box */}
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              <span>STREAM PREVIEW</span>
              <span
                data-testid="simulated-stream-status"
                className="tabular-nums"
              >
                {isComplete ? 'COMPLETE' : 'STREAMING…'}
              </span>
            </div>

            {/* Static screen-reader text alternative */}
            <p className="sr-only">
              Route preview for {routeResult.surface} using {modelsLabel}:{' '}
              {fullPlainText}
            </p>

            <p
              aria-live="off"
              aria-hidden="true"
              data-testid="simulated-stream-output"
              className="min-h-[64px] text-xs leading-relaxed text-[var(--text-secondary)] sm:text-[13px]"
            >
              <TokenizedSegments segments={visibleSegments} />
              {!isComplete && (
                <span
                  aria-hidden="true"
                  className="ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-[var(--accent-primary)]"
                />
              )}
            </p>
          </div>

          {/* One Quiet Footer Note + Launch Link */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
              Local client preview — prefills the live console without sending.
            </span>
            <Link
              href={workspaceHref}
              data-testid="run-in-workspace-link"
              className="inline-flex items-center gap-1 rounded-sm font-mono text-[11px] font-semibold text-[var(--accent-text)] hover:underline"
            >
              <span>Run prompt in Live Workspace</span>
              <ArrowRight className="size-3" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
