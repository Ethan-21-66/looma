'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  Columns2,
  CornerDownLeft,
  Eye,
  EyeOff,
  GitBranch,
  KeyRound,
  Lock,
  MousePointer2,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  Route,
  Scale,
  ShieldCheck,
  Sparkles,
  Terminal,
  Video,
} from 'lucide-react';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { SegmentedThemeControl } from '@/components/showcase/ShowcaseHeader';
import { StudioStoryboardThumb } from '@/components/showcase/StudioStoryboardThumb';
import { Badge } from '@/components/ui/badge';
import {
  buildWorkspaceLaunchUrl,
  MAX_SHOWCASE_PROMPT_LENGTH,
} from '@/lib/showcase/launch-intent';
import { cn } from '@/lib/utils';
import {
  DEMO_SCENES,
  DemoProvider,
  useDemoStage,
} from './DemoProvider';

function buildCustomRouteMarkdown(prompt: string): string {
  const snippet = prompt.length > 96 ? `${prompt.slice(0, 96)}…` : prompt;
  return `### Orchestrated Route Plan *(Simulated)*

1. **Intent classified:** Routed *"${snippet}"* via \`gemini-3.5-flash-lite\` under **Balanced** policy (\`gemini-4-hydrogen\`).
2. **Pre-stream guard:** Verified per-tenant concurrency lease and daily/monthly USD spend caps before opening the stream.
3. **Failover ready:** Armed pre-first-token \`12s\` failover chain across fallback models on HTTP \`429\`, \`402\`, or \`5xx\`.`;
}

function buildCustomCompareLanes(prompt: string): {
  laneA: string;
  laneB: string;
} {
  const topic = prompt.length > 72 ? `${prompt.slice(0, 72)}…` : prompt;
  return {
    laneA: `**Approach A · Structured Architecture**
- Breaks down *"${topic}"* into deterministic, low-latency stages.
- Prioritizes strict concurrency bounds and predictable rollback semantics.
- Ideal when tail latency and failure isolation matter most.`,
    laneB: `**Approach B · Adaptive Throughput**
- Evaluates *"${topic}"* with burst-tolerant buffering and phased cutover.
- Emphasizes zero-downtime observability and incremental verification gates.
- Complements Lane A when balancing peak bursts with safety.`,
  };
}

function buildCustomCanvasCode(prompt: string): string {
  const safeTitle = prompt
    .replace(/[<>]/g, '')
    .slice(0, 34)
    .toUpperCase();
  return `<section class="looma-artifact">
  <header>
    <span>${safeTitle || 'CUSTOM ARTIFACT'}</span>
    <span>CSP SANDBOX · v3</span>
  </header>
  <dl class="metrics">
    <div><dt>Mode</dt><dd>Interactive</dd></div>
    <div><dt>Status</dt><dd>Simulated</dd></div>
    <div><dt>Billed</dt><dd>$0.0000</dd></div>
  </dl>
</section>`;
}

/**
 * Static poster of Scene 01 rendered while Section 07 is >800px offscreen.
 * Ensures fast scrolls and full-page captures never display a blank lazy-load rectangle,
 * while keeping zero timers/rAF loops running offscreen.
 */
function StaticScene01Poster() {
  const scene01 = DEMO_SCENES[0];
  const launchHref = buildWorkspaceLaunchUrl({
    mode: scene01.mode,
    prompt: scene01.defaultPrompt,
    from: 'showcase',
  });

  return (
    <div
      data-testid="live-console-poster"
      className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_18px_48px_-20px_rgba(0,0,0,0.45)]"
    >
      {/* Top Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 sm:px-4">
        <div className="flex flex-wrap items-center gap-1">
          {DEMO_SCENES.map((scene, idx) => (
            <span
              key={scene.id}
              className={cn(
                'inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium',
                idx === 0
                  ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)]'
              )}
            >
              <span className="tabular-nums text-[var(--text-muted)]">
                0{idx + 1}
              </span>
              <span>{scene.shortLabel}</span>
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant="outline"
            className="border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] font-mono text-[10px] font-semibold tracking-wider uppercase text-[var(--accent-text)]"
          >
            SIMULATED DEMO
          </Badge>
        </div>
      </div>

      {/* Progress Rail */}
      <div
        aria-hidden="true"
        className="grid grid-cols-4 gap-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 sm:px-4"
      >
        {DEMO_SCENES.map((scene, idx) => (
          <div
            key={scene.id}
            className="h-1.5 overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
          >
            <div
              className="h-full bg-[var(--accent-fill-strong)]"
              style={{ width: idx === 0 ? '100%' : '0%' }}
            />
          </div>
        ))}
      </div>

      <div className="grid min-h-[380px] bg-[var(--bg-canvas)] lg:grid-cols-[204px_minmax(0,1fr)]">
        <aside className="hidden flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 lg:flex">
          <div className="space-y-3">
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-2.5">
              <div className="flex size-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]">
                <LoomaMark className="size-4" />
              </div>
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Looma Console
              </span>
            </div>

            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Simulated Threads
              </div>
              {DEMO_SCENES.map((scene, idx) => (
                <div
                  key={scene.id}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-[11px] font-medium whitespace-nowrap',
                    idx === 0
                      ? 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)]'
                  )}
                >
                  {scene.sidebarLabel}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[10px] text-[var(--text-secondary)]">
            <div className="font-semibold text-[var(--text-primary)]">
              LOCAL SANDBOX
            </div>
            <div className="mt-1 text-[var(--text-muted)]">
              Zero network · Prefill only
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-col justify-between p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
              <Route className="size-3.5 text-[var(--accent-primary)]" />
              <span className="font-semibold text-[var(--text-primary)]">
                {scene01.tabLabel}
              </span>
            </div>
            <div className="font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
              sim · {scene01.simLatencyMs}ms · ~{scene01.simTokens} tok · $0.0000
            </div>
          </div>

          <div className="my-3.5 space-y-2.5">
            <div className="ml-auto max-w-[92%] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] sm:max-w-[82%]">
              <div className="mb-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                You
              </div>
              {scene01.defaultPrompt}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-secondary)]">
              <Sparkles className="size-3 text-[var(--accent-primary)]" />
              <span>{scene01.policyLabel}</span>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 text-xs">
              <MarkdownRenderer content={scene01.streamMarkdown} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3">
            <span className="font-mono text-[10.5px] text-[var(--text-secondary)]">
              Scroll into view to interact with the live preview.
            </span>
            <Link
              href={launchHref}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
            >
              <Terminal className="size-3.5 text-[var(--accent-text)]" />
              <span>Open in Live Console</span>
              <ArrowRight className="size-3.5 text-[var(--accent-text)]" />
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

function StageViewportContent() {
  const {
    scenes,
    activeSceneIndex,
    activeScene,
    progress,
    isPaused,
    isHoveredOrFocused,
    takeoverActive,
    reducedMotion,
    customPrompt,
    submittedCustomPrompt,
    blindVote,
    modelsRevealed,
    selectScene,
    togglePaused,
    resumeAutoTour,
    setHoverFocusPause,
    triggerTakeover,
    setCustomPrompt,
    runTakeoverPrompt,
    castBlindVote,
    toggleModelsRevealed,
    launchUrl,
  } = useDemoStage();

  const inputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Strict chronological animation timeline (never stream before typing completes):
  //   0.00 -> 0.06 : Ghost cursor glides to input & focuses composer
  //   0.06 -> 0.34 : Prompt types from 0% -> 100% (output NOT streaming yet)
  //   0.34 -> 0.42 : Cursor triggers Simulate -> user prompt bubble + routing chip tick
  //   0.42 -> 0.94 : Assistant streams reply + telemetry increments
  //   0.94 -> 1.00 : Complete hold beat before advancing scene
  const instantFull = takeoverActive || reducedMotion;
  const phase: 'focus' | 'typing' | 'routing' | 'streaming' = instantFull
    ? 'streaming'
    : progress < 0.06
      ? 'focus'
      : progress < 0.34
        ? 'typing'
        : progress < 0.42
          ? 'routing'
          : 'streaming';

  const typingRatio = instantFull
    ? 1
    : progress <= 0.06
      ? 0
      : Math.min(1, (progress - 0.06) / 0.28);

  const streamRatio = instantFull
    ? 1
    : progress < 0.42
      ? 0
      : Math.min(1, (progress - 0.42) / 0.52);

  // Distinct stream speeds for Scene 02 Compare lanes
  const laneARatio = instantFull ? 1 : Math.min(1, streamRatio * 1.18);
  const laneBRatio = instantFull
    ? 1
    : Math.min(1, Math.max(0, (streamRatio - 0.08) * 1.08));

  const activeThreadPrompt = submittedCustomPrompt ?? activeScene.defaultPrompt;

  const displayedInputValue = takeoverActive
    ? customPrompt
    : phase === 'focus'
      ? ''
      : phase === 'typing'
        ? activeScene.defaultPrompt.slice(
            0,
            Math.max(1, Math.round(activeScene.defaultPrompt.length * typingRatio))
          )
        : activeScene.defaultPrompt;

  const routeMarkdownFull = submittedCustomPrompt
    ? buildCustomRouteMarkdown(submittedCustomPrompt)
    : activeScene.streamMarkdown;

  const displayedRouteMarkdown =
    streamRatio <= 0
      ? ''
      : routeMarkdownFull.slice(
          0,
          Math.max(12, Math.round(routeMarkdownFull.length * streamRatio))
        );

  const compareContent = submittedCustomPrompt
    ? buildCustomCompareLanes(submittedCustomPrompt)
    : {
        laneA: activeScene.compareLaneA?.content ?? '',
        laneB: activeScene.compareLaneB?.content ?? '',
      };

  const canvasCodeFull = submittedCustomPrompt
    ? buildCustomCanvasCode(submittedCustomPrompt)
    : (activeScene.canvasCode ?? '');

  const simLatencyNow =
    streamRatio <= 0
      ? 0
      : Math.round(activeScene.simLatencyMs * Math.min(1, streamRatio * 1.35));
  const simTokensNow =
    streamRatio <= 0 ? 0 : Math.round(activeScene.simTokens * streamRatio);

  // Deterministic ghost cursor path strictly synchronized with phases
  const showGhostCursor =
    !takeoverActive && !isPaused && !isHoveredOrFocused && !reducedMotion;
  const cursorPos =
    phase === 'focus'
      ? { left: 32, top: 82 }
      : phase === 'typing'
        ? { left: 34 + typingRatio * 34, top: 82 }
        : phase === 'routing'
          ? { left: 86, top: 82 }
          : { left: 58, top: 52 };

  const handleStageTakeover = () => {
    if (!takeoverActive) {
      triggerTakeover();
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 0);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % scenes.length;
      selectScene(next);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + scenes.length) % scenes.length;
      selectScene(prev);
      tabRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectScene(0);
      tabRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = scenes.length - 1;
      selectScene(last);
      tabRefs.current[last]?.focus();
    }
  };

  const showPromptBubble = phase === 'routing' || phase === 'streaming';

  return (
    <div
      onMouseEnter={() => setHoverFocusPause(true)}
      onMouseLeave={() => setHoverFocusPause(false)}
      onFocusCapture={() => setHoverFocusPause(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setHoverFocusPause(false);
        }
      }}
      className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_18px_48px_-20px_rgba(0,0,0,0.45)]"
    >
      {/* Top Control Strip: Scene Tabs + Pause/Play + Resume Auto-Tour + Theme Toggle + SIMULATED DEMO */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 sm:px-4">
        <div
          role="tablist"
          aria-label="Live Console Preview scenes"
          className="flex flex-wrap items-center gap-1"
        >
          {scenes.map((scene, idx) => {
            const selected = idx === activeSceneIndex;
            return (
              <button
                key={scene.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                type="button"
                role="tab"
                id={`demo-tab-${scene.id}`}
                aria-selected={selected}
                aria-controls={`demo-panel-${scene.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectScene(idx, true)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                data-testid={`demo-scene-tab-${scene.id}`}
                className={cn(
                  'inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors',
                  selected
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
                )}
              >
                <span className="tabular-nums text-[var(--text-muted)]">
                  0{idx + 1}
                </span>
                <span>{scene.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {takeoverActive ? (
            <button
              type="button"
              onClick={resumeAutoTour}
              data-testid="resume-auto-tour"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <RotateCcw className="size-3 text-[var(--accent-text)]" />
              <span>Resume Auto-Tour</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={togglePaused}
              aria-pressed={isPaused}
              aria-label={isPaused ? 'Play scene autoplay' : 'Pause scene autoplay'}
              data-testid="demo-autoplay-toggle"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
            >
              {isPaused ? (
                <>
                  <Play className="size-3 text-[var(--accent-primary)]" />
                  <span>Play</span>
                </>
              ) : (
                <>
                  <Pause className="size-3 text-[var(--accent-primary)]" />
                  <span>Pause</span>
                </>
              )}
            </button>
          )}

          <SegmentedThemeControl compact />

          <Badge
            variant="outline"
            data-testid="stage-c-simulated-badge"
            className="border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] font-mono text-[10px] font-semibold tracking-wider uppercase text-[var(--accent-text)]"
          >
            SIMULATED DEMO
          </Badge>
        </div>
      </div>

      {/* Segmented 4-Scene Progress Rail (high-contrast track in both themes) */}
      <div
        aria-hidden="true"
        className="grid grid-cols-4 gap-1.5 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-1.5 sm:px-4"
      >
        {scenes.map((scene, idx) => {
          const fillPct =
            idx < activeSceneIndex
              ? 100
              : idx === activeSceneIndex
                ? Math.round(progress * 100)
                : 0;
          return (
            <div
              key={scene.id}
              className="h-1.5 overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
            >
              <div
                className="h-full bg-[var(--accent-fill-strong)] transition-[width] duration-75"
                style={{ width: `${fillPct}%` }}
              />
            </div>
          );
        })}
      </div>

      {/* Interactive 3-Zone Console Chrome (Left Sidebar hidden cleanly below lg / on 390px) */}
      <div
        role="tabpanel"
        id={`demo-panel-${activeScene.id}`}
        aria-labelledby={`demo-tab-${activeScene.id}`}
        data-testid="live-console-stage"
        data-takeover={takeoverActive ? 'true' : 'false'}
        data-phase={phase}
        onClick={handleStageTakeover}
        onKeyDown={(e) => {
          if (e.key !== 'Tab' && !takeoverActive) {
            triggerTakeover();
          }
        }}
        className="relative grid min-h-[380px] bg-[var(--bg-canvas)] lg:grid-cols-[204px_minmax(0,1fr)]"
      >
        {/* Left Mini Rail (hidden on mobile/tablet, exact Looma header brand mark, short non-truncating thread names, zero duplicate telemetry) */}
        <aside
          aria-label="Simulated workspace rail"
          className="hidden flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 lg:flex"
        >
          <div className="space-y-3">
            <div className="flex items-center gap-2 border-b border-[var(--border-hairline)] pb-2.5">
              <div className="flex size-7 items-center justify-center rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]">
                <LoomaMark className="size-4" />
              </div>
              <span className="text-xs font-semibold tracking-tight text-[var(--text-primary)]">
                Looma Console
              </span>
            </div>

            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Simulated Threads
              </div>
              {scenes.map((scene, idx) => (
                <button
                  key={scene.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    selectScene(idx, true);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[11px] font-medium whitespace-nowrap transition-colors',
                    idx === activeSceneIndex
                      ? 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                      : 'border border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)]'
                  )}
                >
                  <span>{scene.sidebarLabel}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[10px] text-[var(--text-secondary)]">
            <div className="flex items-center justify-between text-[var(--text-primary)]">
              <span className="font-semibold">LOCAL SANDBOX</span>
              <ShieldCheck className="size-3 text-[var(--status-live)]" />
            </div>
            <div className="mt-1 text-[var(--text-muted)]">
              Zero network · No keys
            </div>
            <div className="mt-0.5 text-[var(--text-muted)]">
              Launch prefills only
            </div>
          </div>
        </aside>

        {/* Center Stage + Composer Dock */}
        <div className="flex min-w-0 flex-col justify-between p-4 sm:p-5">
          {/* Scene Subheader + Single Non-Duplicated Live Telemetry */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
            <div className="flex items-center gap-2 font-mono text-[11px] text-[var(--text-secondary)]">
              {activeScene.id === 'route' && (
                <Route className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
              )}
              {activeScene.id === 'compare' && (
                <Columns2 className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
              )}
              {activeScene.id === 'canvas' && (
                <PanelRight className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
              )}
              {activeScene.id === 'studio' && (
                <Video className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
              )}
              <span className="font-semibold text-[var(--text-primary)]">
                {activeScene.tabLabel}
              </span>
              <span className="hidden text-[var(--text-muted)] md:inline">
                · {activeScene.illustrativeModels.join(' × ')}
              </span>
            </div>

            <div
              data-testid="stage-c-telemetry"
              className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]"
            >
              <span>sim · {simLatencyNow}ms</span>
              <span aria-hidden="true">·</span>
              <span>~{simTokensNow} tok</span>
              <span aria-hidden="true">·</span>
              <span>$0.0000</span>
              {takeoverActive && (
                <span
                  data-testid="takeover-active-pill"
                  className="rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]"
                >
                  Interactive
                </span>
              )}
            </div>
          </div>

          {/* Screen-reader static text alternative for current scene */}
          <p className="sr-only">{activeScene.srSummary}</p>

          {/* Scene Body: User Prompt Bubble + Routing Chip + Scene-Native Looma View (aria-live="off") */}
          <div aria-live="off" className="my-3.5 flex-1 space-y-2.5">
            {showPromptBubble ? (
              <>
                {/* User Prompt Bubble */}
                <div
                  data-testid="stage-c-user-bubble"
                  className="ml-auto max-w-[95%] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)] sm:max-w-[84%]"
                >
                  <div className="mb-0.5 flex items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    <span>You</span>
                    <span>
                      {submittedCustomPrompt ? 'Custom Prompt' : 'Prompt'}
                    </span>
                  </div>
                  <p>{activeThreadPrompt}</p>
                </div>

                {/* Routing Policy Chip */}
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="stage-c-route-chip"
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[10.5px] transition-colors',
                      phase === 'routing'
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                    )}
                  >
                    <Sparkles className="size-3 shrink-0 text-[var(--accent-primary)]" />
                    <span>
                      {phase === 'routing'
                        ? 'Classifying intent via gemini-3.5-flash-lite…'
                        : activeScene.policyLabel}
                    </span>
                  </span>
                </div>
              </>
            ) : (
              /* Typing / Focus waiting state — output strictly has NOT started streaming yet */
              <div
                data-testid="stage-c-awaiting-submit"
                className="flex min-h-[168px] flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 p-4 text-center"
              >
                <div className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-secondary)]">
                  <Sparkles className="size-3.5 text-[var(--accent-primary)]" />
                  <span>
                    {phase === 'focus'
                      ? 'Focusing composer…'
                      : 'Drafting prompt in composer…'}
                  </span>
                </div>
                <p className="mt-1.5 max-w-md font-mono text-[11px] text-[var(--text-muted)]">
                  Auto-routing and token streaming begin only after prompt
                  submission.
                </p>
              </div>
            )}

            {/* Scene Output — rendered ONLY once streaming phase starts (streamRatio > 0) */}
            {phase === 'streaming' && (
              <>
                {activeScene.id === 'route' && (
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5 text-xs">
                    <MarkdownRenderer content={displayedRouteMarkdown} />
                  </div>
                )}

                {activeScene.id === 'compare' && (
                  <div className="space-y-2.5">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {/* Lane 1 */}
                      <div
                        className={cn(
                          'rounded-lg border bg-[var(--bg-surface)] p-3 text-xs transition-colors',
                          blindVote === 'A'
                            ? 'border-[var(--accent-primary)]'
                            : 'border-[var(--border-hairline)]'
                        )}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[10.5px]">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {modelsRevealed
                              ? activeScene.compareLaneA?.revealedModel
                              : 'Model A · Masked'}
                          </span>
                          <span className="tabular-nums text-[var(--text-secondary)]">
                            {activeScene.compareLaneA?.latencyLabel} ·{' '}
                            {activeScene.compareLaneA?.speedLabel}
                          </span>
                        </div>
                        <MarkdownRenderer
                          content={compareContent.laneA.slice(
                            0,
                            Math.max(
                              16,
                              Math.round(
                                compareContent.laneA.length * laneARatio
                              )
                            )
                          )}
                        />
                      </div>

                      {/* Lane 2 */}
                      <div
                        className={cn(
                          'rounded-lg border bg-[var(--bg-surface)] p-3 text-xs transition-colors',
                          blindVote === 'B'
                            ? 'border-[var(--accent-primary)]'
                            : 'border-[var(--border-hairline)]'
                        )}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[10.5px]">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {modelsRevealed
                              ? activeScene.compareLaneB?.revealedModel
                              : 'Model B · Masked'}
                          </span>
                          <span className="tabular-nums text-[var(--text-secondary)]">
                            {activeScene.compareLaneB?.latencyLabel} ·{' '}
                            {activeScene.compareLaneB?.speedLabel}
                          </span>
                        </div>
                        <MarkdownRenderer
                          content={compareContent.laneB.slice(
                            0,
                            Math.max(
                              12,
                              Math.round(
                                compareContent.laneB.length * laneBRatio
                              )
                            )
                          )}
                        />
                      </div>
                    </div>

                    {/* Blind Vote + Reveal Models Bar */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[10.5px]"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => castBlindVote('A')}
                          aria-pressed={blindVote === 'A'}
                          data-testid="compare-vote-a"
                          className={cn(
                            'inline-flex h-7 items-center gap-1 rounded border px-2 font-medium transition-colors',
                            blindVote === 'A'
                              ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          {blindVote === 'A' && (
                            <Check className="size-3 text-[var(--accent-text)]" />
                          )}
                          <span>Vote A</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => castBlindVote('B')}
                          aria-pressed={blindVote === 'B'}
                          data-testid="compare-vote-b"
                          className={cn(
                            'inline-flex h-7 items-center gap-1 rounded border px-2 font-medium transition-colors',
                            blindVote === 'B'
                              ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                          )}
                        >
                          {blindVote === 'B' && (
                            <Check className="size-3 text-[var(--accent-text)]" />
                          )}
                          <span>Vote B</span>
                        </button>
                        <span className="inline-flex items-center gap-1 px-1.5 text-[var(--text-muted)]">
                          <Scale className="size-3 text-[var(--accent-primary)]" />
                          <span>AI Judge ready</span>
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={toggleModelsRevealed}
                        data-testid="compare-reveal-models"
                        className="inline-flex h-7 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                      >
                        {modelsRevealed ? (
                          <>
                            <EyeOff className="size-3 text-[var(--accent-primary)]" />
                            <span>Hide Identities</span>
                          </>
                        ) : (
                          <>
                            <Eye className="size-3 text-[var(--accent-primary)]" />
                            <span>Reveal Models</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {activeScene.id === 'canvas' && (
                  <div className="grid gap-2.5 md:grid-cols-2">
                    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                      <div className="mb-2 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[10.5px]">
                        <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                          <GitBranch className="size-3 text-[var(--accent-primary)]" />
                          v3 · Active
                        </span>
                        <span className="flex items-center gap-1 text-[var(--status-live)]">
                          <Lock className="size-3" />
                          CSP Sandbox
                        </span>
                      </div>
                      <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        <code>
                          {canvasCodeFull.slice(
                            0,
                            Math.max(
                              28,
                              Math.round(canvasCodeFull.length * streamRatio)
                            )
                          )}
                        </code>
                      </pre>
                    </div>
                    <div className="flex flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-2 font-mono text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                        <span>Usage Ledger · Simulated</span>
                        <span>AES-256-GCM Vault</span>
                      </div>
                      <div className="my-3 grid grid-cols-3 gap-2 text-center font-mono">
                        <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Input
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            {Math.round(1240 * streamRatio).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Cached
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            {Math.round(820 * streamRatio).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Billed
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--accent-text)]">
                            $0.0000
                          </div>
                        </div>
                      </div>
                      <div className="font-mono text-[10px] text-[var(--text-muted)]">
                        Sandboxed preview · Versioned snapshots · Share link ready
                      </div>
                    </div>
                  </div>
                )}

                {activeScene.id === 'studio' && (
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {/* Kling Studio Storyboard Frames */}
                    <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                      <div className="mb-2 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[10.5px]">
                        <span className="font-semibold text-[var(--text-primary)]">
                          Kling Queue · kling-v1.6
                        </span>
                        <span className="text-[var(--text-muted)]">
                          Idempotent
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                        {[
                          { label: 'Frame 01 · T2I', variant: 0 as const, readyAt: 0.25 },
                          { label: 'Frame 02 · I2V', variant: 1 as const, readyAt: 0.65 },
                        ].map((item) => {
                          const ready = streamRatio >= item.readyAt;
                          return (
                            <div
                              key={item.label}
                              className="space-y-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-[var(--text-primary)]">
                                  {item.label}
                                </span>
                                <span
                                  className={
                                    ready
                                      ? 'text-[var(--status-live)]'
                                      : 'text-[var(--text-muted)]'
                                  }
                                >
                                  {ready ? 'Ready' : 'Queued'}
                                </span>
                              </div>
                              <StudioStoryboardThumb
                                variant={item.variant}
                                className="h-14 w-full"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* BYOK Vault: Masked Key, Tested Badge, Daily USD Spend Cap Bar */}
                    <div className="flex flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[10.5px]">
                        <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                          <KeyRound className="size-3 text-[var(--accent-primary)]" />
                          BYOK Vault
                        </span>
                        <span className="flex items-center gap-1 text-[var(--status-live)]">
                          <ShieldCheck className="size-3" />
                          Server-side encrypted
                        </span>
                      </div>

                      <div className="space-y-2 font-mono text-[10.5px]">
                        <div className="flex items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
                          <span className="tabular-nums text-[var(--text-primary)]">
                            gsk_••••••••4a9f
                          </span>
                          <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-live)]">
                            <Check className="size-2.5" />
                            Tested
                          </span>
                        </div>

                        <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-[var(--text-secondary)]">
                              Daily USD Cap (Illustrative)
                            </span>
                            <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                              $1.42 / $10.00
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                            <div
                              className="h-full bg-[var(--accent-fill-strong)] transition-[width] duration-150"
                              style={{
                                width: `${Math.max(14, Math.round(14.2 * streamRatio))}%`,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Interactive Composer Dock + Secondary-Styled Open in Live Console Launch Contract */}
          <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runTakeoverPrompt();
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <label htmlFor="stage-c-composer" className="sr-only">
                Try your own prompt in the simulated console
              </label>
              <input
                ref={inputRef}
                id="stage-c-composer"
                type="text"
                maxLength={MAX_SHOWCASE_PROMPT_LENGTH}
                value={displayedInputValue}
                onFocus={() => {
                  if (!takeoverActive) triggerTakeover();
                }}
                onChange={(e) => {
                  if (!takeoverActive) triggerTakeover();
                  setCustomPrompt(e.target.value);
                }}
                placeholder="Click or type to take over the simulated console..."
                data-testid="stage-c-composer-input"
                className={cn(
                  'h-10 w-full min-w-0 overflow-hidden text-ellipsis rounded-lg border bg-[var(--bg-surface)] pr-3.5 pl-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none sm:flex-1',
                  phase === 'focus' || phase === 'typing'
                    ? 'border-[var(--accent-primary)]'
                    : 'border-[var(--border-hairline)]'
                )}
              />
              <button
                type="submit"
                data-testid="stage-c-run-demo"
                className={cn(
                  'inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors',
                  phase === 'routing'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                )}
              >
                <span>Simulate</span>
                <CornerDownLeft className="size-3.5 text-[var(--accent-primary)]" />
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-[var(--text-secondary)]">
                {takeoverActive
                  ? 'Interactive simulation active — launch carries your prompt without sending.'
                  : 'Click or press any key inside the stage to take over.'}
              </span>
              <Link
                href={launchUrl}
                onClick={(e) => e.stopPropagation()}
                data-testid="open-in-live-console-link"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
              >
                <Terminal className="size-3.5 text-[var(--accent-text)]" />
                <span>Open in Live Console</span>
                <ArrowRight className="size-3.5 text-[var(--accent-text)]" />
              </Link>
            </div>
          </div>
        </div>

        {/* Deterministic Ghost Cursor during Autoplay */}
        {showGhostCursor && (
          <div
            aria-hidden="true"
            data-testid="demo-ghost-cursor"
            className="pointer-events-none absolute z-10 hidden transition-all duration-300 lg:block"
            style={{
              left: `${cursorPos.left}%`,
              top: `${cursorPos.top}%`,
            }}
          >
            <MousePointer2
              className="size-4 text-[var(--accent-primary)] drop-shadow-sm"
              fill="currentColor"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function LiveConsolePreview() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver !== 'function') {
      const id = window.setTimeout(() => setNearViewport(true), 0);
      return () => window.clearTimeout(id);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setNearViewport(Boolean(entry?.isIntersecting));
      },
      { rootMargin: '800px 0px 800px 0px', threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={sectionRef}
      id="live-console-preview"
      aria-labelledby="section-console-preview-heading"
      className="relative z-10 mx-auto w-full max-w-[1160px] scroll-mt-20 border-t border-[var(--border-hairline)] px-4 py-12 sm:px-6 lg:px-8 lg:py-[88px]"
    >
      <div
        data-readable="true"
        className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"
      >
        <div>
          <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--text-muted)]">
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full bg-[var(--accent-primary)]"
            />
            <span>07 · LIVE CONSOLE PREVIEW / QUICK LAUNCH</span>
          </div>
          <h2
            id="section-console-preview-heading"
            className="mt-3 max-w-[22ch] text-balance text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
          >
            Test the console before signing in.
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
            Cycle through Auto-Route, Parallel Compare, Living Canvas, and Media
            Studio — or click anywhere inside to take over, type your own prompt,
            and carry it directly into the live console.
          </p>
        </div>
      </div>

      {nearViewport ? (
        <DemoProvider active={nearViewport}>
          <StageViewportContent />
        </DemoProvider>
      ) : (
        <StaticScene01Poster />
      )}
    </section>
  );
}
