'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Columns2,
  CornerDownLeft,
  Cpu,
  PanelRight,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  buildWorkspaceLaunchUrl,
  MAX_SHOWCASE_PROMPT_LENGTH,
} from '@/lib/showcase/launch-intent';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import {
  countSegmentsChars,
  sliceStreamSegments,
  type StreamSegment,
} from '@/lib/showcase/stream-tokens';
import { cn } from '@/lib/utils';
import { TokenizedSegments } from './TokenizedStreamView';

const SIMULATION_DURATION_MS = 5200;

interface HeroLanePreview {
  label: string;
  model: string;
  latencyMs: number;
  tokens: number;
  segments: StreamSegment[];
}

interface SimulatedRouteResult {
  intent: string;
  surface: string;
  policy: string;
  targetModels: string[];
  fallbackChain: string;
  modeParam: 'chat' | 'compare';
  openCanvas: boolean;
  laneA: HeroLanePreview;
  laneB: HeroLanePreview;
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
      intent: 'Multi-Model Compare',
      surface: 'Split Arena',
      policy: 'Balanced · 2.5s cap',
      targetModels: ['gemini-4-hydrogen', 'openai/gpt-oss-120b'],
      fallbackChain: 'gemini-3.5-flash → command-a-03-2025',
      modeParam: 'compare',
      openCanvas: false,
      laneA: {
        label: 'Lane A',
        model: 'gemini-4-hydrogen',
        latencyMs: 38,
        tokens: 54,
        segments: [
          { text: 'Enforces ', style: 'plain' },
          { text: 'bounded channel backpressure', style: 'bold' },
          { text: ' with per-tenant leases (', style: 'plain' },
          { text: 'MAX_STREAMS = 2', style: 'code' },
          {
            text: ') and deterministic cleanup inside ',
            style: 'plain',
          },
          { text: 'cancel()', style: 'code' },
          { text: '.', style: 'plain' },
        ],
      },
      laneB: {
        label: 'Lane B',
        model: 'openai/gpt-oss-120b',
        latencyMs: 52,
        tokens: 49,
        segments: [
          { text: 'Pairs ', style: 'plain' },
          { text: 'token-bucket admission', style: 'bold' },
          { text: ' with ', style: 'plain' },
          { text: '15s', style: 'code' },
          {
            text: ' SSE keep-alive heartbeats and instant pre-first-token failover on ',
            style: 'plain',
          },
          { text: '429 / 5xx', style: 'code' },
          { text: '.', style: 'plain' },
        ],
      },
    };
  }

  if (
    /\b(canvas|widget|dashboard|html|react|ui|chart|diagram|prototype)\b/.test(
      lower
    )
  ) {
    return {
      intent: 'Interactive Artifact',
      surface: 'Living Canvas',
      policy: 'Balanced · CSP Sandbox',
      targetModels: ['gemini-4-hydrogen', 'gemini-3.5-flash'],
      fallbackChain: 'gemini-3.5-flash → qwen/qwen3.8-27b',
      modeParam: 'chat',
      openCanvas: true,
      laneA: {
        label: 'Primary Artifact',
        model: 'gemini-4-hydrogen',
        latencyMs: 44,
        tokens: 61,
        segments: [
          { text: 'Opens ', style: 'plain' },
          { text: 'Living Canvas', style: 'bold' },
          { text: ' inside a strict ', style: 'plain' },
          { text: 'CSP sandbox', style: 'code' },
          {
            text: ' with live HTML telemetry counters, versioned snapshots, and one-click export.',
            style: 'plain',
          },
        ],
      },
      laneB: {
        label: 'Companion Verification',
        model: 'gemini-3.5-flash',
        latencyMs: 29,
        tokens: 34,
        segments: [
          { text: 'Validates ', style: 'plain' },
          { text: 'tabular-nums', style: 'code' },
          {
            text: ' ledger alignment, zero inline external requests, and shareable snapshot state.',
            style: 'plain',
          },
        ],
      },
    };
  }

  return {
    intent: 'Fast Technical Audit',
    surface: 'Auto-Route Console',
    policy: 'Fastest · Pre-token failover',
    targetModels: ['gemini-3.5-flash', 'command-a-03-2025'],
    fallbackChain: 'gemini-4-hydrogen → openai/gpt-oss-20b',
    modeParam: 'chat',
    openCanvas: false,
    laneA: {
      label: 'Primary Synthesis',
      model: 'gemini-3.5-flash',
      latencyMs: 29,
      tokens: 46,
      segments: [
        { text: '1. Scope every user table to ', style: 'plain' },
        { text: 'TO authenticated', style: 'code' },
        { text: ' with ', style: 'plain' },
        { text: 'requesting_user_id()', style: 'code' },
        { text: '.  2. Revoke ', style: 'plain' },
        { text: 'anon EXECUTE', style: 'code' },
        { text: ' on RPCs.', style: 'plain' },
      ],
    },
    laneB: {
      label: 'Grounded Cross-Check',
      model: 'command-a-03-2025',
      latencyMs: 41,
      tokens: 38,
      segments: [
        { text: 'Verifies ', style: 'plain' },
        { text: 'AES-256-GCM', style: 'bold' },
        {
          text: ' server-side BYOK storage and negative User-B isolation probes before release.',
          style: 'plain',
        },
      ],
    },
  };
}

export function ShowcaseHeroDemo() {
  const [prompt, setPrompt] = useState<string>(SUGGESTION_CHIPS[0].prompt);
  const [activePrompt, setActivePrompt] = useState<string>(
    SUGGESTION_CHIPS[0].prompt
  );
  const [userEdited, setUserEdited] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [runCounter, setRunCounter] = useState<number>(0);

  const inputWrapRef = useRef<HTMLDivElement | null>(null);
  const routeNodesRef = useRef<HTMLDivElement | null>(null);
  const pulseFiredRunRef = useRef<number>(-1);

  const routeResult = useMemo(
    () => classifySimulatedPrompt(activePrompt),
    [activePrompt]
  );

  const emitWeavePulse = useCallback(() => {
    if (typeof window === 'undefined' || isStaticMotionPreferred()) return;
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const inRect = inputWrapRef.current?.getBoundingClientRect();
    const outRect = routeNodesRef.current?.getBoundingClientRect();
    const fromX = inRect ? (inRect.left + inRect.width * 0.5) / vw : 0.5;
    const fromY = inRect ? (inRect.top + inRect.height * 0.5) / vh : 0.62;
    const toX = outRect ? (outRect.left + outRect.width * 0.5) / vw : 0.5;
    const toY = outRect ? (outRect.top + outRect.height * 0.5) / vh : 0.78;

    window.dispatchEvent(
      new CustomEvent('looma:weave-pulse', {
        detail: { fromX, fromY, toX, toY },
      })
    );
  }, []);

  useEffect(() => {
    if (isStaticMotionPreferred()) {
      const id = window.setTimeout(() => setProgress(1), 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    const startMs = performance.now();
    const initId = window.setTimeout(() => {
      if (!cancelled) setProgress(0);
    }, 0);

    let unsub: (() => void) | null = null;
    unsub = subscribeRaf((now) => {
      if (cancelled) return;
      const elapsed = now - startMs;
      const next = Math.min(1, elapsed / SIMULATION_DURATION_MS);
      setProgress(next);
      if (next >= 0.28 && pulseFiredRunRef.current !== runCounter) {
        pulseFiredRunRef.current = runCounter;
        emitWeavePulse();
      }
      if (next >= 1) {
        unsub?.();
        unsub = null;
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      unsub?.();
    };
  }, [emitWeavePulse, routeResult, runCounter]);

  const handleRunSimulation = (nextPrompt?: string) => {
    const candidate = (nextPrompt ?? prompt).trim();
    if (!candidate) return;
    setUserEdited(false);
    setPrompt(candidate);
    setActivePrompt(candidate);
    pulseFiredRunRef.current = runCounter + 1;
    emitWeavePulse();
    setRunCounter((c) => c + 1);
  };

  // Choreographed timeline:
  //   0.00 -> 0.28 : Natural-speed prompt typing
  //   0.28 -> 0.48 : Sequential route chips light (Intent 0.28 -> Models 0.35 -> Policy 0.42)
  //   0.48 -> 0.96 : Two parallel lanes stream with offset timing (Lane A 0.48, Lane B 0.55)
  const typingRatio = Math.min(1, progress / 0.28);
  const isTyping = !userEdited && progress < 0.28;
  const displayedInput = userEdited
    ? prompt
    : progress < 0.28
      ? activePrompt.slice(
          0,
          Math.max(1, Math.round(activePrompt.length * typingRatio))
        )
      : activePrompt;

  const intentLit = progress >= 0.28;
  const modelsLit = progress >= 0.35;
  const policyLit = progress >= 0.42;

  const laneARatio = Math.min(1, Math.max(0, (progress - 0.48) / 0.44));
  const laneBRatio = Math.min(1, Math.max(0, (progress - 0.55) / 0.41));
  const isComplete = progress >= 0.96;

  const laneASegments = useMemo(() => {
    if (laneARatio <= 0) return [];
    const total = countSegmentsChars(routeResult.laneA.segments);
    return sliceStreamSegments(
      routeResult.laneA.segments,
      Math.max(1, Math.round(total * laneARatio))
    );
  }, [laneARatio, routeResult.laneA.segments]);

  const laneBSegments = useMemo(() => {
    if (laneBRatio <= 0) return [];
    const total = countSegmentsChars(routeResult.laneB.segments);
    return sliceStreamSegments(
      routeResult.laneB.segments,
      Math.max(1, Math.round(total * laneBRatio))
    );
  }, [laneBRatio, routeResult.laneB.segments]);

  const laneALatencyNow = Math.round(
    routeResult.laneA.latencyMs * Math.min(1, laneARatio * 1.4)
  );
  const laneATokensNow = Math.round(routeResult.laneA.tokens * laneARatio);

  const laneBLatencyNow = Math.round(
    routeResult.laneB.latencyMs * Math.min(1, laneBRatio * 1.4)
  );
  const laneBTokensNow = Math.round(routeResult.laneB.tokens * laneBRatio);

  const totalTokensNow = laneATokensNow + laneBTokensNow;

  const workspaceHref = buildWorkspaceLaunchUrl({
    mode: routeResult.openCanvas ? 'canvas' : routeResult.modeParam,
    prompt: activePrompt,
    from: 'showcase',
  });

  const modelsLabel = routeResult.targetModels.join(' × ');
  const fullSrSummary = useMemo(() => {
    const a = routeResult.laneA.segments.map((s) => s.text).join('');
    const b = routeResult.laneB.segments.map((s) => s.text).join('');
    return `Route preview for ${routeResult.surface} using ${modelsLabel}. ${routeResult.laneA.label}: ${a} ${routeResult.laneB.label}: ${b}`;
  }, [modelsLabel, routeResult]);

  return (
    <section
      aria-label="Interactive prompt-to-route preview"
      className="mx-auto mt-10 w-full max-w-[920px] text-left sm:mt-12"
    >
      <div
        data-theme-surface
        data-rim-card="true"
        className="loom-card-rim overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)]"
      >
        {/* Console Header Bar — ONE SIMULATED DEMO badge, mono >= 12px */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2.5">
          <div className="flex items-center gap-2 font-mono text-xs font-medium tracking-wider uppercase text-[var(--text-secondary)]">
            <Cpu className="size-3.5 text-[var(--accent-primary)]" />
            <span>PROMPT-TO-ROUTE PREVIEW</span>
          </div>
          <span
            data-testid="simulated-demo-badge"
            className="inline-flex items-center gap-1.5 rounded border border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] px-2.5 py-0.5 font-mono text-xs font-semibold tracking-wider uppercase text-[var(--accent-text)]"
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
          className="border-b border-[var(--border-hairline)] p-4 sm:p-5"
        >
          <label htmlFor="showcase-route-input" className="sr-only">
            Enter a prompt to preview Looma routing
          </label>
          <div
            ref={inputWrapRef}
            className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <div className="relative flex w-full min-w-0 items-center sm:flex-1">
              <input
                id="showcase-route-input"
                type="text"
                maxLength={MAX_SHOWCASE_PROMPT_LENGTH}
                value={displayedInput}
                onFocus={() => setUserEdited(true)}
                onChange={(e) => {
                  setUserEdited(true);
                  setPrompt(e.target.value);
                }}
                title={prompt}
                placeholder="Ask anything to preview how Looma routes models..."
                className={cn(
                  'h-11 w-full min-w-0 overflow-hidden text-ellipsis rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] pr-7 pl-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none',
                  isTyping
                    ? 'border-[var(--accent-primary)]'
                    : 'border-[var(--border-hairline)]'
                )}
              />
              {isTyping && (
                <span
                  aria-hidden="true"
                  className="loom-caret pointer-events-none absolute right-2.5 h-4 w-[2px] rounded-full bg-[var(--accent-primary)]"
                />
              )}
            </div>
            <button
              type="submit"
              className="loom-btn inline-flex h-11 shrink-0 items-center justify-center gap-1.5 bg-[var(--accent-fill-strong)] px-4 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)]"
            >
              <span>Preview Route</span>
              <CornerDownLeft className="size-3.5" />
            </button>
          </div>

          {/* 3 Suggestion Chips (trigger weave pulse on click) */}
          <div
            aria-label="Prompt suggestions"
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            {SUGGESTION_CHIPS.map((chip) => {
              const selected = activePrompt === chip.prompt;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleRunSimulation(chip.prompt)}
                  className={cn(
                    'inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-medium transition-colors',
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

        {/* Sequential Route Chips (Intent -> Models -> Policy) + Two Offset Parallel Streaming Lanes */}
        <div className="space-y-4 bg-[var(--bg-surface)] p-4 sm:p-5">
          <div
            ref={routeNodesRef}
            className="grid items-stretch gap-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)_minmax(0,1fr)]"
          >
            {/* Chip 1: Intent */}
            <div
              data-testid="hero-chip-intent"
              data-lit={intentLit ? 'true' : 'false'}
              className={cn(
                'flex h-full flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] px-3.5 py-3 transition-colors duration-200',
                intentLit
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>1 · Intent</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 rounded-full transition-colors',
                    intentLit
                      ? 'bg-[var(--accent-primary)]'
                      : 'bg-[var(--border-strong)]'
                  )}
                />
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                {routeResult.modeParam === 'compare' ? (
                  <Columns2 className="size-4 shrink-0 text-[var(--accent-primary)]" />
                ) : routeResult.openCanvas ? (
                  <PanelRight className="size-4 shrink-0 text-[var(--accent-primary)]" />
                ) : (
                  <Zap className="size-4 shrink-0 text-[var(--accent-primary)]" />
                )}
                <span>{routeResult.surface}</span>
              </div>
              <div className="mt-1 font-mono text-xs text-[var(--text-secondary)]">
                {routeResult.intent}
              </div>
            </div>

            {/* Chip 2: Models */}
            <div
              data-testid="hero-chip-models"
              data-lit={modelsLit ? 'true' : 'false'}
              className={cn(
                'flex h-full flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] px-3.5 py-3 transition-colors duration-200',
                modelsLit
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>2 · Models</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 rounded-full transition-colors',
                    modelsLit
                      ? 'bg-[var(--accent-primary)]'
                      : 'bg-[var(--border-strong)]'
                  )}
                />
              </div>
              <div
                title={modelsLabel}
                className="mt-1.5 break-words font-mono text-xs leading-snug font-semibold text-[var(--text-primary)]"
              >
                {modelsLabel}
              </div>
              <div
                title={`fallback: ${routeResult.fallbackChain}`}
                className="mt-1 break-words font-mono text-xs leading-snug text-[var(--text-muted)]"
              >
                fallback: {routeResult.fallbackChain}
              </div>
            </div>

            {/* Chip 3: Policy */}
            <div
              data-testid="hero-chip-policy"
              data-lit={policyLit ? 'true' : 'false'}
              className={cn(
                'flex h-full flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] px-3.5 py-3 transition-colors duration-200',
                policyLit
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>3 · Policy</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-1.5 rounded-full transition-colors',
                    policyLit
                      ? 'bg-[var(--accent-primary)]'
                      : 'bg-[var(--border-strong)]'
                  )}
                />
              </div>
              <div className="mt-1.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--text-primary)]">
                <Shield className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                <span>{routeResult.policy}</span>
              </div>
              <div
                data-testid="simulated-telemetry-tokens"
                className="mt-1 flex flex-wrap items-center gap-x-1.5 font-mono text-xs tabular-nums text-[var(--text-secondary)]"
              >
                <span className="whitespace-nowrap">~{totalTokensNow} tok</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">0 billed</span>
              </div>
            </div>
          </div>

          {/* Static screen-reader summary */}
          <p className="sr-only">{fullSrSummary}</p>

          {/* Two Parallel Lanes Streaming with Offset Timing & Ticking Tabular-Nums */}
          <div
            aria-live="off"
            aria-hidden="true"
            data-testid="simulated-stream-output"
            className="grid gap-3 md:grid-cols-2"
          >
            {/* Lane A */}
            <div className="flex min-h-[126px] flex-col justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 font-mono text-xs">
                <span className="font-semibold text-[var(--text-primary)]">
                  {routeResult.laneA.label} · {routeResult.laneA.model}
                </span>
                <span
                  data-testid="simulated-telemetry-latency"
                  className="tabular-nums text-[var(--text-secondary)]"
                >
                  {laneALatencyNow}ms · ~{laneATokensNow} tok
                </span>
              </div>
              <p className="flex-1 text-sm leading-[1.58] text-[var(--text-secondary)]">
                {laneASegments.length > 0 ? (
                  <>
                    <TokenizedSegments segments={laneASegments} />
                    {laneARatio < 1 && (
                      <span className="ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-[var(--accent-primary)]" />
                    )}
                  </>
                ) : (
                  <span className="block pt-4">
                    <span className="block h-px w-full bg-[var(--border-hairline)]" />
                  </span>
                )}
              </p>
            </div>

            {/* Lane B (Offset Start) */}
            <div className="flex min-h-[126px] flex-col justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 font-mono text-xs">
                <span className="font-semibold text-[var(--text-primary)]">
                  {routeResult.laneB.label} · {routeResult.laneB.model}
                </span>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  {laneBLatencyNow}ms · ~{laneBTokensNow} tok
                </span>
              </div>
              <p className="flex-1 text-sm leading-[1.58] text-[var(--text-secondary)]">
                {laneBSegments.length > 0 ? (
                  <>
                    <TokenizedSegments segments={laneBSegments} />
                    {laneBRatio < 1 && (
                      <span className="ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-[var(--accent-primary)]" />
                    )}
                  </>
                ) : (
                  <span className="block pt-4">
                    <span className="block h-px w-full bg-[var(--border-hairline)]" />
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* One Quiet Footer Note + Status + Launch Link (mono >= 12px) */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-xs">
            <span className="text-[var(--text-muted)]">
              Local preview — prefills the live console without sending.
            </span>
            <div className="flex items-center gap-3">
              <span
                data-testid="simulated-stream-status"
                className="tabular-nums uppercase text-[var(--text-muted)]"
              >
                {isComplete ? 'COMPLETE' : 'STREAMING'}
              </span>
              <Link
                href={workspaceHref}
                data-testid="run-in-workspace-link"
                className="inline-flex items-center gap-1 rounded-sm font-semibold text-[var(--accent-text)] hover:underline"
              >
                <span>Run prompt in Live Workspace</span>
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
