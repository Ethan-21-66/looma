'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Columns2,
  CornerDownLeft,
  Cpu,
  PanelRight,
  RotateCcw,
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
import { useBidirectionalDeckDemo } from '@/lib/showcase/use-deck-demo';
import {
  countSegmentsChars,
  sliceStreamSegments,
  type StreamSegment,
} from '@/lib/showcase/stream-tokens';
import { cn } from '@/lib/utils';
import { TokenizedSegments } from './TokenizedStreamView';

const SIMULATION_DURATION_MS = 5200;
const HERO_FRAME_LAND_MS = 720; // Composer starts typing after initial hero settle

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
    id: 'kyoto-walk',
    label: '3-day Kyoto architecture walk',
    prompt:
      'Plan a 3-day Kyoto architectural walking itinerary with transit timing and quiet coffee stops.',
  },
  {
    id: 'compare-recursion',
    label: 'Explain recursion two ways',
    prompt:
      'Compare two ways to explain recursion to a beginner: one visual analogy, one minimal code example.',
  },
  {
    id: 'canvas-status',
    label: 'Weekly HTML status card',
    prompt:
      'Turn this weekly project update into a clean, interactive one-page HTML status card.',
  },
] as const;

function classifySimulatedPrompt(input: string): SimulatedRouteResult {
  const lower = input.toLowerCase();

  if (/\b(compare|vs\.?|versus|two ways|recursion|analogy|arena|side-by-side)\b/.test(lower)) {
    return {
      intent: 'Parallel Compare',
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
        tokens: 58,
        segments: [
          { text: 'Picture nested ', style: 'plain' },
          { text: 'Matryoshka wooden dolls', style: 'bold' },
          {
            text: ': opening each doll reveals a smaller copy until the tiniest solid piece (the ',
            style: 'plain',
          },
          { text: 'base case', style: 'code' },
          { text: ') stops the sequence.', style: 'plain' },
        ],
      },
      laneB: {
        label: 'Lane B',
        model: 'openai/gpt-oss-120b',
        latencyMs: 51,
        tokens: 54,
        segments: [
          { text: 'Write ', style: 'plain' },
          { text: 'countdown(n)', style: 'code' },
          { text: ': stop immediately when ', style: 'plain' },
          { text: 'n === 0', style: 'code' },
          { text: ', otherwise print ', style: 'plain' },
          { text: 'n', style: 'code' },
          { text: ' and call ', style: 'plain' },
          { text: 'countdown(n - 1)', style: 'code' },
          { text: '.', style: 'plain' },
        ],
      },
    };
  }

  if (
    /\b(canvas|status card|widget|weekly|dashboard|html|react|ui|chart|diagram|prototype)\b/.test(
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
          { text: 'Builds a ', style: 'plain' },
          { text: 'Weekly Q2 Status Card', style: 'bold' },
          { text: ' inside a sealed ', style: 'plain' },
          { text: 'CSP sandbox', style: 'code' },
          {
            text: ' with shipped milestones, open blockers, and versioned snapshots.',
            style: 'plain',
          },
        ],
      },
      laneB: {
        label: 'Layout Check',
        model: 'gemini-3.5-flash',
        latencyMs: 29,
        tokens: 36,
        segments: [
          { text: 'Checks ', style: 'plain' },
          { text: 'tabular-nums', style: 'code' },
          {
            text: ' alignment, responsive spacing, and clean one-click HTML export.',
            style: 'plain',
          },
        ],
      },
    };
  }

  return {
    intent: 'Planning & Travel',
    surface: 'Auto-Route Console',
    policy: 'Balanced · 2.5s cap',
    targetModels: ['gemini-4-hydrogen', 'gemini-3.5-flash'],
    fallbackChain: 'gemini-3.5-flash → command-a-03-2025',
    modeParam: 'chat',
    openCanvas: false,
    laneA: {
      label: 'Primary Route',
      model: 'gemini-4-hydrogen',
      latencyMs: 34,
      tokens: 62,
      segments: [
        { text: 'Day 1: ', style: 'bold' },
        { text: 'Kyoto City Kyocera Museum of Art (', style: 'plain' },
        { text: 'Tozai Line', style: 'code' },
        {
          text: '), Nanzen-ji red-brick aqueduct, and espresso at ',
          style: 'plain',
        },
        { text: 'Weekenders Coffee', style: 'bold' },
        { text: '.', style: 'plain' },
      ],
    },
    laneB: {
      label: 'Transit & Pacing',
      model: 'gemini-3.5-flash',
      latencyMs: 26,
      tokens: 44,
      segments: [
        { text: 'Pairs ', style: 'plain' },
        { text: 'Karasuma Line', style: 'code' },
        {
          text: ' north-south hops from Tadao Ando’s Garden of Fine Arts to Kengo Kuma’s ',
          style: 'plain',
        },
        { text: 'ShinPuhKan', style: 'bold' },
        { text: ' and ', style: 'plain' },
        { text: 'Kaikado Café', style: 'bold' },
        { text: '.', style: 'plain' },
      ],
    },
  };
}

export function ShowcaseHeroDemo() {
  const [prompt, setPrompt] = useState<string>(SUGGESTION_CHIPS[0].prompt);
  const [activePrompt, setActivePrompt] = useState<string>(
    SUGGESTION_CHIPS[0].prompt
  );
  const [userInteracted, setUserInteracted] = useState(false);
  const [userEdited, setUserEdited] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [manualRunCounter, setManualRunCounter] = useState<number>(0);

  const sectionRef = useRef<HTMLElement | null>(null);
  const inputWrapRef = useRef<HTMLDivElement | null>(null);
  const routeNodesRef = useRef<HTMLDivElement | null>(null);
  const pulseFiredRunRef = useRef<string>('');
  const mountTimeRef = useRef<number | null>(null);
  const { isFocused: previewInFocus, playKey, staticMode, triggerReplay } =
    useBidirectionalDeckDemo(sectionRef, userInteracted, 0.04);

  useEffect(() => {
    if (mountTimeRef.current === null) {
      mountTimeRef.current = performance.now();
    }
  }, []);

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
    if (!previewInFocus) {
      const resetId = window.setTimeout(() => setProgress(0), 0);
      return () => window.clearTimeout(resetId);
    }
    if (staticMode || isStaticMotionPreferred()) {
      const id = window.setTimeout(() => setProgress(1), 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    const runSignature = `${playKey}-${manualRunCounter}`;
    const sinceMount =
      mountTimeRef.current !== null ? performance.now() - mountTimeRef.current : HERO_FRAME_LAND_MS;
    const remainingLoadDelay = Math.max(0, Math.round(HERO_FRAME_LAND_MS - sinceMount));
    const startDelay = manualRunCounter === 0 ? Math.max(120, remainingLoadDelay) : 0;

    const initId = window.setTimeout(() => {
      if (!cancelled) setProgress(0);
    }, 0);

    const startTimer = window.setTimeout(() => {
      if (cancelled) return;
      const startMs = performance.now();
      unsub = subscribeRaf((now) => {
        if (cancelled) return;
        const elapsed = now - startMs;
        const next = Math.min(1, elapsed / SIMULATION_DURATION_MS);
        setProgress(next);
        if (next >= 0.28 && pulseFiredRunRef.current !== runSignature) {
          pulseFiredRunRef.current = runSignature;
          emitWeavePulse();
        }
        if (next >= 1) {
          unsub?.();
          unsub = null;
        }
      });
    }, startDelay);

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      window.clearTimeout(startTimer);
      unsub?.();
    };
  }, [
    emitWeavePulse,
    manualRunCounter,
    playKey,
    previewInFocus,
    routeResult,
    staticMode,
  ]);

  const handleRunSimulation = (nextPrompt?: string) => {
    const candidate = (nextPrompt ?? prompt).trim();
    if (!candidate) return;
    setUserInteracted(true);
    setUserEdited(false);
    setPrompt(candidate);
    setActivePrompt(candidate);
    pulseFiredRunRef.current = `${playKey}-${manualRunCounter + 1}`;
    emitWeavePulse();
    setManualRunCounter((c) => c + 1);
  };

  const handleReplay = () => {
    setUserEdited(false);
    setManualRunCounter((c) => c + 1);
    triggerReplay();
  };

  // Choreographed timeline (starts only after ~880ms first-deck choreography lands):
  //   0.00         : Clean standby before typing begins
  //   0.00 -> 0.28 : Natural-speed prompt typing
  //   0.28 -> 0.55 : Sequential route chips pulse (Intent 0.28 -> Models 0.35 -> Policy 0.42), then settle calm
  //   0.48 -> 0.96 : Two parallel lanes stream with offset timing (Lane A 0.48, Lane B 0.55)
  const typingRatio = Math.min(1, progress / 0.28);
  const isTyping = !userEdited && progress > 0 && progress < 0.28;
  const displayedInput = userEdited
    ? prompt
    : progress <= 0
      ? ''
      : progress < 0.28
        ? activePrompt.slice(
            0,
            Math.max(1, Math.round(activePrompt.length * typingRatio))
          )
        : activePrompt;

  const intentLit = progress >= 0.28;
  const modelsLit = progress >= 0.35;
  const policyLit = progress >= 0.42;

  // Vermilion border illuminates ONLY during each card's active step pulse window; settles to crisp neutral hairline
  const intentActive = progress >= 0.28 && progress < 0.39;
  const modelsActive = progress >= 0.35 && progress < 0.47;
  const policyActive = progress >= 0.42 && progress < 0.55;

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
      ref={sectionRef}
      aria-label="Interactive prompt-to-route preview"
      className="mx-auto w-full max-w-[960px] text-left"
    >
      <div
        data-theme-surface
        data-rim-card="true"
        data-hero-console-anchor="true"
        className="loom-card-rim loom-deck-card overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)]"
      >
        {/* Console Header Bar — ONE SIMULATED DEMO badge, mono >= 12px */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2.5">
          <div className="flex items-center gap-2 font-mono text-xs font-medium tracking-wider uppercase text-[var(--text-secondary)]">
            <Cpu className="size-3.5 text-[var(--accent-primary)]" />
            <span>PROMPT-TO-ROUTE PREVIEW</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReplay}
              aria-label="Replay prompt-to-route preview"
              data-testid="hero-demo-replay"
              className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="size-3" />
              <span>Replay</span>
            </button>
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
                onFocus={() => {
                  setUserInteracted(true);
                  setUserEdited(true);
                }}
                onChange={(e) => {
                  setUserInteracted(true);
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
            className="grid items-stretch gap-2.5 md:grid-cols-[minmax(0,0.82fr)_minmax(0,1.92fr)_minmax(0,0.82fr)]"
          >
            {/* Chip 1: Intent */}
            <div
              data-testid="hero-chip-intent"
              data-lit={intentLit ? 'true' : 'false'}
              data-active={intentActive ? 'true' : 'false'}
              className={cn(
                'flex h-full flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors duration-200',
                intentActive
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

            {/* Chip 2: Models (full desktop width without ellipsis; whitespace-nowrap + tooltip on narrow viewports) */}
            <div
              data-testid="hero-chip-models"
              data-lit={modelsLit ? 'true' : 'false'}
              data-active={modelsActive ? 'true' : 'false'}
              className={cn(
                'flex h-full min-w-0 flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors duration-200',
                modelsActive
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
                role="note"
                aria-label={`Active models: ${modelsLabel}`}
                data-testid="hero-models-value"
                className="mt-1.5 whitespace-nowrap font-mono text-[11px] leading-snug font-semibold text-[var(--text-primary)] lg:text-xs"
              >
                {modelsLabel}
              </div>
              <div
                title={`Fallback chain: ${routeResult.fallbackChain}`}
                role="note"
                aria-label={`Fallback chain: ${routeResult.fallbackChain}`}
                data-testid="hero-fallback-value"
                className="mt-1 whitespace-nowrap font-mono text-[10.5px] leading-snug text-[var(--text-muted)] sm:text-[11px] lg:text-xs"
              >
                fallback: {routeResult.fallbackChain}
              </div>
            </div>

            {/* Chip 3: Policy */}
            <div
              data-testid="hero-chip-policy"
              data-lit={policyLit ? 'true' : 'false'}
              data-active={policyActive ? 'true' : 'false'}
              className={cn(
                'flex h-full flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors duration-200',
                policyActive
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
            <div className="flex min-h-[126px] min-w-0 flex-col justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 font-mono text-xs">
                <span
                  title={`${routeResult.laneA.label} · ${routeResult.laneA.model}`}
                  className="min-w-0 truncate whitespace-nowrap font-semibold text-[var(--text-primary)]"
                >
                  {routeResult.laneA.label} · {routeResult.laneA.model}
                </span>
                <span
                  data-testid="simulated-telemetry-latency"
                  className="shrink-0 whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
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
            <div className="flex min-h-[126px] min-w-0 flex-col justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 font-mono text-xs">
                <span
                  title={`${routeResult.laneB.label} · ${routeResult.laneB.model}`}
                  className="min-w-0 truncate whitespace-nowrap font-semibold text-[var(--text-primary)]"
                >
                  {routeResult.laneB.label} · {routeResult.laneB.model}
                </span>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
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
                className="inline-flex min-h-[44px] items-center gap-1 rounded-sm font-semibold text-[var(--accent-text)] hover:underline lg:min-h-[32px]"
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
