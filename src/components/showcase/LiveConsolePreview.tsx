'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
import { LoomaMark } from '@/components/shell/LoomaMark';
import { StudioStoryboardThumb } from '@/components/showcase/StudioStoryboardThumb';
import { TokenizedStreamView } from '@/components/showcase/TokenizedStreamView';
import { Badge } from '@/components/ui/badge';
import {
  buildWorkspaceLaunchUrl,
  MAX_SHOWCASE_PROMPT_LENGTH,
} from '@/lib/showcase/launch-intent';
import {
  countBlocksChars,
  sliceStreamBlocks,
  type StreamBlock,
} from '@/lib/showcase/stream-tokens';
import { cn } from '@/lib/utils';
import { DEMO_SCENES, DemoProvider, useDemoStage } from './DemoProvider';

const STAGE_HEIGHT_CLASS = 'h-[540px] sm:h-[520px] lg:h-[512px]';

function buildCustomRouteBlocks(prompt: string): StreamBlock[] {
  const snippet = prompt.length > 88 ? `${prompt.slice(0, 88)}…` : prompt;
  return [
    {
      type: 'heading',
      segments: [{ text: 'Orchestrated Route Plan', style: 'plain' }],
    },
    {
      type: 'ordered-list',
      items: [
        [
          { text: 'Intent classified:', style: 'bold' },
          { text: ` Routed "${snippet}" via `, style: 'plain' },
          { text: 'gemini-3.5-flash-lite', style: 'code' },
          { text: ' under ', style: 'plain' },
          { text: 'Balanced', style: 'bold' },
          { text: ' policy (', style: 'plain' },
          { text: 'gemini-4-hydrogen', style: 'code' },
          { text: ').', style: 'plain' },
        ],
        [
          { text: 'Pre-stream guard:', style: 'bold' },
          {
            text: ' Verified per-tenant concurrency lease and daily/monthly USD spend caps before opening the stream.',
            style: 'plain',
          },
        ],
        [
          { text: 'Failover ready:', style: 'bold' },
          { text: ' Armed pre-first-token ', style: 'plain' },
          { text: '12s', style: 'code' },
          { text: ' failover chain on HTTP ', style: 'plain' },
          { text: '429', style: 'code' },
          { text: ', ', style: 'plain' },
          { text: '402', style: 'code' },
          { text: ', or ', style: 'plain' },
          { text: '5xx', style: 'code' },
          { text: '.', style: 'plain' },
        ],
      ],
    },
  ];
}

function buildCustomCompareBlocks(prompt: string): {
  laneA: StreamBlock[];
  laneB: StreamBlock[];
} {
  const topic = prompt.length > 68 ? `${prompt.slice(0, 68)}…` : prompt;
  return {
    laneA: [
      {
        type: 'paragraph',
        segments: [
          { text: 'Approach A · Structured Architecture', style: 'bold' },
        ],
      },
      {
        type: 'bullet-list',
        items: [
          [
            {
              text: `Breaks down "${topic}" into deterministic, low-latency stages.`,
              style: 'plain',
            },
          ],
          [
            {
              text: 'Prioritizes strict concurrency bounds and predictable rollback semantics.',
              style: 'plain',
            },
          ],
          [
            {
              text: 'Ideal when tail latency and failure isolation matter most.',
              style: 'plain',
            },
          ],
        ],
      },
    ],
    laneB: [
      {
        type: 'paragraph',
        segments: [{ text: 'Approach B · Adaptive Throughput', style: 'bold' }],
      },
      {
        type: 'bullet-list',
        items: [
          [
            {
              text: `Evaluates "${topic}" with burst-tolerant buffering and phased cutover.`,
              style: 'plain',
            },
          ],
          [
            {
              text: 'Emphasizes zero-downtime observability and incremental verification gates.',
              style: 'plain',
            },
          ],
          [
            {
              text: 'Complements Lane A when balancing peak bursts with safety.',
              style: 'plain',
            },
          ],
        ],
      },
    ],
  };
}

function buildCustomCanvasCode(prompt: string): string {
  const safeTitle = prompt.replace(/[<>]/g, '').slice(0, 34).toUpperCase();
  return `<section class="looma-artifact">
  <header>
    <span>${safeTitle || 'CUSTOM ARTIFACT'}</span>
    <span>CSP SANDBOX · v3</span>
  </header>
  <dl class="metrics">
    <div><dt>Mode</dt><dd>Interactive</dd></div>
    <div><dt>Status</dt><dd>Ready</dd></div>
    <div><dt>Billed</dt><dd>$0.0000</dd></div>
  </dl>
</section>`;
}

/**
 * Immediate static shell of Scene 01 rendered before Section 07 enters the 800px hydration margin.
 * Matches the live stage height pixel-for-pixel so hydration produces CLS = 0.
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
      data-theme-surface
      className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_18px_48px_-20px_rgba(0,0,0,0.34)]"
    >
      {/* Top Control Strip */}
      <div className="flex flex-col gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 sm:px-4 md:flex-row md:items-center md:justify-between">
        <div className="scrollbar-none flex flex-nowrap items-center gap-1 overflow-x-auto snap-x snap-mandatory">
          {DEMO_SCENES.map((scene, idx) => (
            <span
              key={scene.id}
              className={cn(
                'inline-flex min-h-[32px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium',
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

        <div className="flex shrink-0 items-center justify-between gap-2 md:justify-end">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] font-medium text-[var(--text-primary)]">
            <Pause className="size-3 text-[var(--accent-primary)]" />
            <span>Pause</span>
          </span>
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

      {/* Matching Mobile Thread Switcher Bar (guarantees 0 CLS on <lg hydration) */}
      <div
        aria-hidden="true"
        className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 lg:hidden"
      >
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
          Thread
        </span>
        <div className="flex h-7 min-w-0 flex-1 items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 font-mono text-[11px] font-medium text-[var(--text-primary)]">
          01 · {scene01.sidebarLabel}
        </div>
      </div>

      {/* Fixed-Height Stage Body */}
      <div
        className={cn(
          'grid bg-[var(--bg-canvas)] lg:grid-cols-[204px_minmax(0,1fr)]',
          STAGE_HEIGHT_CLASS
        )}
      >
        <aside className="hidden h-full flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 lg:flex">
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
                Threads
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
            <div className="flex items-center justify-between text-[var(--text-primary)]">
              <span className="font-semibold">LOCAL SANDBOX</span>
              <ShieldCheck className="size-3 text-[var(--status-live)]" />
            </div>
            <div className="mt-1 text-[var(--text-muted)]">
              Zero network · Prefill only
            </div>
          </div>
        </aside>

        <div className="flex h-full min-h-0 min-w-0 flex-col p-3.5 sm:p-5">
          {/* Subheader */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5 md:flex-nowrap">
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-mono text-[11px] text-[var(--text-secondary)]">
              <Route className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {scene01.tabLabel}
              </span>
            </div>
            <div className="shrink-0 whitespace-nowrap font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]">
              sim · {scene01.simLatencyMs}ms · ~{scene01.simTokens} tok · $0.0000
            </div>
          </div>

          {/* Internally scrollable transcript */}
          <div
            tabIndex={0}
            aria-label="Console preview output"
            className="my-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5 focus-visible:rounded-md"
          >
            <div className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] sm:ml-auto sm:max-w-[84%]">
              <div className="mb-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                You
              </div>
              {scene01.defaultPrompt}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-secondary)]">
              <Sparkles className="size-3 text-[var(--accent-primary)]" />
              <span>{scene01.policyLabel}</span>
            </div>

            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
              <TokenizedStreamView blocks={scene01.streamBlocks} />
            </div>
          </div>

          {/* Pinned Bottom Composer Dock */}
          <div className="shrink-0 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex h-10 w-full min-w-0 items-center truncate rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-secondary)] sm:flex-1">
                <span className="truncate">{scene01.defaultPrompt}</span>
              </div>
              <span className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-primary)]">
                <span>Simulate</span>
                <CornerDownLeft className="size-3.5 text-[var(--accent-primary)]" />
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                Local preview — launch prefills the live console without sending.
              </span>
              <Link
                href={launchHref}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]"
              >
                <Terminal className="size-3.5 text-[var(--accent-text)]" />
                <span>Open in Live Console</span>
                <ArrowRight className="size-3.5 text-[var(--accent-text)]" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type GhostTargetId = 'simulate' | 'vote-a' | 'reveal' | 'canvas-v3' | null;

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
    canvasVersion,
    selectScene,
    togglePaused,
    resumeAutoTour,
    setHoverFocusPause,
    triggerTakeover,
    setCustomPrompt,
    runTakeoverPrompt,
    castBlindVote,
    toggleModelsRevealed,
    setCanvasVersion,
    launchUrl,
  } = useDemoStage();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const simulateBtnRef = useRef<HTMLButtonElement | null>(null);
  const voteABtnRef = useRef<HTMLButtonElement | null>(null);
  const revealBtnRef = useRef<HTMLButtonElement | null>(null);
  const canvasV3BtnRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const autoActionFiredRef = useRef<string>('');

  const [isDesktopPointer, setIsDesktopPointer] = useState(false);
  const [ghostCoords, setGhostCoords] = useState<{
    x: number;
    y: number;
    visible: boolean;
    pressed: boolean;
  }>({ x: 0, y: 0, visible: false, pressed: false });

  useEffect(() => {
    const check = () => {
      if (typeof window === 'undefined') return;
      const finePointer =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      setIsDesktopPointer(finePointer && window.innerWidth >= 1024);
    };
    check();
    window.addEventListener('resize', check, { passive: true });
    return () => window.removeEventListener('resize', check);
  }, []);

  // Strict chronological animation timeline (never stream before typing completes):
  //   0.00 -> 0.06 : Quiet standby + active composer caret
  //   0.06 -> 0.33 : Prompt types cleanly from 0% -> 100% (output strictly standby)
  //   0.33 -> 0.41 : Ghost cursor clicks measured Simulate -> user prompt bubble + routing tick
  //   0.41 -> 0.94 : Assistant streams pre-tokenized segments + telemetry increments
  //   0.94 -> 1.00 : Complete hold beat before advancing scene
  const instantFull = takeoverActive || reducedMotion;
  const phase: 'focus' | 'typing' | 'routing' | 'streaming' = instantFull
    ? 'streaming'
    : progress < 0.06
      ? 'focus'
      : progress < 0.33
        ? 'typing'
        : progress < 0.41
          ? 'routing'
          : 'streaming';

  const typingRatio = instantFull
    ? 1
    : progress <= 0.06
      ? 0
      : Math.min(1, (progress - 0.06) / 0.27);

  const streamRatio = instantFull
    ? 1
    : progress < 0.41
      ? 0
      : Math.min(1, (progress - 0.41) / 0.51);

  const laneARatio = instantFull ? 1 : Math.min(1, streamRatio * 1.18);
  const laneBRatio = instantFull
    ? 1
    : Math.min(1, Math.max(0, (streamRatio - 0.08) * 1.08));

  // Determine if the ghost cursor should briefly target a REAL measured control
  const allowGhost =
    isDesktopPointer &&
    !takeoverActive &&
    !isPaused &&
    !isHoveredOrFocused &&
    !reducedMotion;

  let ghostTarget: GhostTargetId = null;
  let ghostPressed = false;
  if (allowGhost) {
    if (progress >= 0.32 && progress < 0.4) {
      ghostTarget = 'simulate';
      ghostPressed = progress >= 0.35 && progress < 0.39;
    } else if (activeScene.id === 'compare') {
      if (progress >= 0.74 && progress < 0.81) {
        ghostTarget = 'vote-a';
        ghostPressed = progress >= 0.77 && progress < 0.8;
      } else if (progress >= 0.83 && progress < 0.9) {
        ghostTarget = 'reveal';
        ghostPressed = progress >= 0.86 && progress < 0.89;
      }
    } else if (activeScene.id === 'canvas') {
      if (progress >= 0.72 && progress < 0.8) {
        ghostTarget = 'canvas-v3';
        ghostPressed = progress >= 0.75 && progress < 0.79;
      }
    }
  }

  // Trigger real UI state changes exactly when ghost cursor presses a real control during autoplay
  useEffect(() => {
    if (takeoverActive || reducedMotion) {
      autoActionFiredRef.current = '';
      return;
    }
    if (progress < 0.1) {
      autoActionFiredRef.current = '';
      return;
    }
    if (
      activeScene.id === 'compare' &&
      progress >= 0.77 &&
      !autoActionFiredRef.current.includes('vote-a')
    ) {
      autoActionFiredRef.current += '|vote-a';
      const id = window.setTimeout(() => castBlindVote('A', true), 0);
      return () => window.clearTimeout(id);
    }
    if (
      activeScene.id === 'compare' &&
      progress >= 0.86 &&
      !autoActionFiredRef.current.includes('reveal')
    ) {
      autoActionFiredRef.current += '|reveal';
      const id = window.setTimeout(() => toggleModelsRevealed(true, true), 0);
      return () => window.clearTimeout(id);
    }
    if (
      activeScene.id === 'canvas' &&
      progress >= 0.75 &&
      !autoActionFiredRef.current.includes('canvas-v3')
    ) {
      autoActionFiredRef.current += '|canvas-v3';
      const id = window.setTimeout(() => setCanvasVersion('v3', true), 0);
      return () => window.clearTimeout(id);
    }
  }, [
    activeScene.id,
    castBlindVote,
    progress,
    reducedMotion,
    setCanvasVersion,
    takeoverActive,
    toggleModelsRevealed,
  ]);

  // Measure target button bounds relative to stage container whenever ghostTarget changes
  useEffect(() => {
    if (!ghostTarget || !stageRef.current) {
      const id = window.setTimeout(
        () => setGhostCoords((prev) => (prev.visible ? { ...prev, visible: false, pressed: false } : prev)),
        0
      );
      return () => window.clearTimeout(id);
    }

    const targetEl =
      ghostTarget === 'simulate'
        ? simulateBtnRef.current
        : ghostTarget === 'vote-a'
          ? voteABtnRef.current
          : ghostTarget === 'reveal'
            ? revealBtnRef.current
            : canvasV3BtnRef.current;

    if (!targetEl) return;

    const stageRect = stageRef.current.getBoundingClientRect();
    const btnRect = targetEl.getBoundingClientRect();
    const x = Math.round(btnRect.left - stageRect.left + btnRect.width * 0.62);
    const y = Math.round(btnRect.top - stageRect.top + btnRect.height * 0.58);

    const id = window.setTimeout(() => {
      setGhostCoords({ x, y, visible: true, pressed: ghostPressed });
    }, 0);
    return () => window.clearTimeout(id);
  }, [ghostTarget, ghostPressed]);

  const activeThreadPrompt = submittedCustomPrompt ?? activeScene.defaultPrompt;

  const displayedInputValue = takeoverActive
    ? customPrompt
    : phase === 'focus'
      ? ''
      : phase === 'typing'
        ? activeScene.defaultPrompt.slice(
            0,
            Math.max(
              1,
              Math.round(activeScene.defaultPrompt.length * typingRatio)
            )
          )
        : activeScene.defaultPrompt;

  // Pre-tokenized blocks (guaranteed zero raw **, *, or ` mid-stream!)
  const routeBlocksFull = useMemo(
    () =>
      submittedCustomPrompt
        ? buildCustomRouteBlocks(submittedCustomPrompt)
        : activeScene.streamBlocks,
    [activeScene.streamBlocks, submittedCustomPrompt]
  );

  const visibleRouteBlocks = useMemo(() => {
    if (streamRatio <= 0) return [];
    const total = countBlocksChars(routeBlocksFull);
    return sliceStreamBlocks(
      routeBlocksFull,
      Math.max(12, Math.round(total * streamRatio))
    );
  }, [routeBlocksFull, streamRatio]);

  const compareBlocksFull = useMemo(
    () =>
      submittedCustomPrompt
        ? buildCustomCompareBlocks(submittedCustomPrompt)
        : {
            laneA: activeScene.compareLaneA?.blocks ?? [],
            laneB: activeScene.compareLaneB?.blocks ?? [],
          },
    [
      activeScene.compareLaneA?.blocks,
      activeScene.compareLaneB?.blocks,
      submittedCustomPrompt,
    ]
  );

  const visibleLaneABlocks = useMemo(() => {
    if (laneARatio <= 0) return [];
    const total = countBlocksChars(compareBlocksFull.laneA);
    return sliceStreamBlocks(
      compareBlocksFull.laneA,
      Math.max(10, Math.round(total * laneARatio))
    );
  }, [compareBlocksFull.laneA, laneARatio]);

  const visibleLaneBBlocks = useMemo(() => {
    if (laneBRatio <= 0) return [];
    const total = countBlocksChars(compareBlocksFull.laneB);
    return sliceStreamBlocks(
      compareBlocksFull.laneB,
      Math.max(10, Math.round(total * laneBRatio))
    );
  }, [compareBlocksFull.laneB, laneBRatio]);

  const canvasCodeFull = submittedCustomPrompt
    ? buildCustomCanvasCode(submittedCustomPrompt)
    : canvasVersion === 'v2'
      ? (activeScene.canvasCodeV2 ?? '')
      : (activeScene.canvasCodeV3 ?? '');

  const simLatencyNow =
    streamRatio <= 0
      ? 0
      : Math.round(activeScene.simLatencyMs * Math.min(1, streamRatio * 1.35));
  const simTokensNow =
    streamRatio <= 0 ? 0 : Math.round(activeScene.simTokens * streamRatio);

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
  const isCompareBlind = activeScene.id === 'compare' && !modelsRevealed;

  // Subheader title + models: strictly masked while Compare Blind Mode is active
  const subheaderTitle = isCompareBlind
    ? 'Blind Arena · 2 Masked Lanes'
    : activeScene.tabLabel;
  const subheaderModels = isCompareBlind
    ? null
    : activeScene.illustrativeModels.join(' × ');

  return (
    <div
      data-theme-surface
      onMouseEnter={() => setHoverFocusPause(true)}
      onMouseLeave={() => setHoverFocusPause(false)}
      onFocusCapture={() => setHoverFocusPause(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setHoverFocusPause(false);
        }
      }}
      className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[0_18px_48px_-20px_rgba(0,0,0,0.34)]"
    >
      {/* Top Control Strip: Single-Row Scroll-Snap Tabs on 390px + Compact Utility Row (NO duplicate theme toggle) */}
      <div className="flex flex-col gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 sm:px-4 md:flex-row md:items-center md:justify-between">
        <div
          role="tablist"
          aria-label="Live Console Preview scenes"
          data-testid="demo-scene-tablist"
          className="scrollbar-none flex flex-nowrap items-center gap-1 overflow-x-auto snap-x snap-mandatory"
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
                  'inline-flex min-h-[32px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors',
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

        {/* Compact Utility Row: Pause/Resume + ONE SIMULATED DEMO badge */}
        <div className="flex shrink-0 items-center justify-between gap-2 md:justify-end">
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
              aria-label={
                isPaused ? 'Play scene autoplay' : 'Pause scene autoplay'
              }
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

          <Badge
            variant="outline"
            data-testid="stage-c-simulated-badge"
            className="border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] font-mono text-[10px] font-semibold tracking-wider uppercase text-[var(--accent-text)]"
          >
            SIMULATED DEMO
          </Badge>
        </div>
      </div>

      {/* Segmented 4-Scene Progress Rail */}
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

      {/* Compact Mobile / Tablet Scene-Thread Switcher (visible when desktop sidebar is hidden below lg) */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 lg:hidden">
        <label
          htmlFor="stage-mobile-thread-select"
          className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]"
        >
          Thread
        </label>
        <select
          id="stage-mobile-thread-select"
          data-testid="mobile-thread-switcher"
          value={activeSceneIndex}
          onChange={(e) => selectScene(Number(e.target.value), true)}
          className="h-7 min-w-0 flex-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 font-mono text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
        >
          {scenes.map((scene, idx) => (
            <option key={scene.id} value={idx}>
              0{idx + 1} · {scene.sidebarLabel}
            </option>
          ))}
        </select>
      </div>

      {/* Fixed-Height Interactive 3-Zone Console Chrome (CLS = 0 across all 4 scenes) */}
      <div
        ref={stageRef}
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
        className={cn(
          'relative grid bg-[var(--bg-canvas)] lg:grid-cols-[204px_minmax(0,1fr)]',
          STAGE_HEIGHT_CLASS
        )}
      >
        {/* Left Mini Rail (Desktop >= lg) */}
        <aside
          aria-label="Workspace thread rail"
          className="hidden h-full flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3 lg:flex"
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
                Threads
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

        {/* Center Stage (Internally Scrollable) + Pinned Bottom Composer Dock */}
        <div className="flex h-full min-h-0 min-w-0 flex-col p-3.5 sm:p-5">
          {/* Scene Subheader: Single-Row at 1024px+ (md:flex-nowrap) + Blind Mode Masked Header */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5 md:flex-nowrap">
            <div
              data-testid="stage-c-subheader-title"
              className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-mono text-[11px] text-[var(--text-secondary)]"
            >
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
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {subheaderTitle}
              </span>
              {subheaderModels && (
                <span className="hidden truncate text-[var(--text-muted)] lg:inline">
                  · {subheaderModels}
                </span>
              )}
            </div>

            <div
              data-testid="stage-c-telemetry"
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-[10.5px] tabular-nums text-[var(--text-secondary)]"
            >
              <span>sim · {simLatencyNow}ms</span>
              <span aria-hidden="true">·</span>
              <span>~{simTokensNow} tok</span>
              <span aria-hidden="true">·</span>
              <span>$0.0000</span>
              {takeoverActive && (
                <span
                  data-testid="takeover-active-pill"
                  className="ml-0.5 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]"
                >
                  Interactive
                </span>
              )}
            </div>
          </div>

          {/* Screen-reader static text alternative for current scene */}
          <p className="sr-only">{activeScene.srSummary}</p>

          {/* Internally Scrollable Transcript / Preview Body */}
          <div
            aria-live="off"
            tabIndex={0}
            aria-label="Console preview output"
            className="my-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5 focus-visible:rounded-md"
          >
            {showPromptBubble ? (
              <>
                {/* User Prompt Bubble — full-width on 390px (zero left indent), right-aligned on sm+ */}
                <div
                  data-testid="stage-c-user-bubble"
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-xs leading-relaxed text-[var(--text-primary)] sm:ml-auto sm:max-w-[84%]"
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
              /* Quiet Architectural Standby State (1px loom standby line, zero meta-debug copy) */
              <div
                data-testid="stage-c-standby"
                className="flex h-full min-h-[168px] flex-col items-center justify-center px-6"
              >
                <div className="relative flex w-full max-w-md items-center">
                  <div className="h-px w-full bg-[var(--border-hairline)]" />
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-[var(--accent-primary)]"
                  />
                </div>
              </div>
            )}

            {/* Scene Output — rendered ONLY once streaming phase starts */}
            {phase === 'streaming' && (
              <>
                {activeScene.id === 'route' && (
                  <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                    <TokenizedStreamView blocks={visibleRouteBlocks} />
                  </div>
                )}

                {activeScene.id === 'compare' && (
                  <div className="space-y-2.5">
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {/* Lane 1 */}
                      <div
                        className={cn(
                          'rounded-lg border bg-[var(--bg-surface)] p-3 transition-colors',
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
                        <TokenizedStreamView blocks={visibleLaneABlocks} />
                      </div>

                      {/* Lane 2 */}
                      <div
                        className={cn(
                          'rounded-lg border bg-[var(--bg-surface)] p-3 transition-colors',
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
                        <TokenizedStreamView blocks={visibleLaneBBlocks} />
                      </div>
                    </div>

                    {/* Blind Vote + Reveal Models Bar */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-[10.5px]"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          ref={voteABtnRef}
                          type="button"
                          onClick={() => castBlindVote('A')}
                          aria-pressed={blindVote === 'A'}
                          data-testid="compare-vote-a"
                          data-ghost-pressed={
                            ghostTarget === 'vote-a' && ghostPressed
                              ? 'true'
                              : undefined
                          }
                          className={cn(
                            'inline-flex h-7 items-center gap-1 rounded border px-2 font-medium transition-colors',
                            blindVote === 'A' ||
                              (ghostTarget === 'vote-a' && ghostPressed)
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
                        ref={revealBtnRef}
                        type="button"
                        onClick={() => toggleModelsRevealed()}
                        data-testid="compare-reveal-models"
                        data-ghost-pressed={
                          ghostTarget === 'reveal' && ghostPressed
                            ? 'true'
                            : undefined
                        }
                        className={cn(
                          'inline-flex h-7 items-center gap-1.5 rounded border px-2.5 font-medium text-[var(--text-primary)] transition-colors',
                          ghostTarget === 'reveal' && ghostPressed
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:border-[var(--accent-primary)]'
                        )}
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
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[10.5px]"
                      >
                        <div className="flex items-center gap-1">
                          <GitBranch className="size-3 text-[var(--accent-primary)]" />
                          <button
                            type="button"
                            onClick={() => setCanvasVersion('v2')}
                            className={cn(
                              'rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                              canvasVersion === 'v2'
                                ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            )}
                          >
                            v2
                          </button>
                          <button
                            ref={canvasV3BtnRef}
                            type="button"
                            onClick={() => setCanvasVersion('v3')}
                            data-testid="canvas-version-v3"
                            data-ghost-pressed={
                              ghostTarget === 'canvas-v3' && ghostPressed
                                ? 'true'
                                : undefined
                            }
                            className={cn(
                              'rounded border px-1.5 py-0.5 text-[10px] transition-colors',
                              canvasVersion === 'v3' ||
                                (ghostTarget === 'canvas-v3' && ghostPressed)
                                ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--text-primary)]'
                                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            )}
                          >
                            v3
                          </button>
                        </div>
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
                        <span>Usage Ledger</span>
                        <span>AES-256-GCM Vault</span>
                      </div>
                      <div className="my-3 grid grid-cols-3 gap-2 text-center font-mono">
                        <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Input
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            {Math.round(
                              (canvasVersion === 'v2' ? 1040 : 1240) *
                                streamRatio
                            ).toLocaleString()}
                          </div>
                        </div>
                        <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Cached
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                            {Math.round(
                              (canvasVersion === 'v2' ? 0 : 820) * streamRatio
                            ).toLocaleString()}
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
                          {
                            label: 'Frame 01 · T2I',
                            variant: 0 as const,
                            readyAt: 0.25,
                          },
                          {
                            label: 'Frame 02 · I2V',
                            variant: 1 as const,
                            readyAt: 0.65,
                          },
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
                              Daily USD Cap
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

          {/* Pinned Bottom Composer Dock */}
          <div className="shrink-0 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runTakeoverPrompt();
              }}
              className="flex flex-col gap-2 sm:flex-row sm:items-center"
            >
              <label htmlFor="stage-c-composer" className="sr-only">
                Try your own prompt in the console preview
              </label>
              <div className="relative flex w-full min-w-0 items-center sm:flex-1">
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
                  placeholder="Click or type to take over the console..."
                  data-testid="stage-c-composer-input"
                  className={cn(
                    'h-10 w-full min-w-0 overflow-hidden text-ellipsis rounded-lg border bg-[var(--bg-surface)] pr-7 pl-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-primary)] focus:outline-none',
                    phase === 'focus' || phase === 'typing'
                      ? 'border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)]'
                  )}
                />
                {(phase === 'focus' || phase === 'typing') &&
                  !takeoverActive &&
                  !reducedMotion && (
                    <span
                      aria-hidden="true"
                      data-testid="composer-active-caret"
                      className="loom-caret pointer-events-none absolute right-2.5 h-4 w-[2px] rounded-full bg-[var(--accent-primary)]"
                    />
                  )}
              </div>
              <button
                ref={simulateBtnRef}
                type="submit"
                data-testid="stage-c-run-demo"
                data-ghost-pressed={
                  ghostTarget === 'simulate' && ghostPressed ? 'true' : undefined
                }
                className={cn(
                  'inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors',
                  phase === 'routing' ||
                    (ghostTarget === 'simulate' && ghostPressed)
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                )}
              >
                <span>Simulate</span>
                <CornerDownLeft className="size-3.5 text-[var(--accent-primary)]" />
              </button>
            </form>

            {/* One Quiet Footer Note + Secondary-Accent Launch Contract */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
                Local preview — launch prefills the live console without sending.
              </span>
              <Link
                href={launchUrl}
                onClick={(e) => e.stopPropagation()}
                data-testid="open-in-live-console-link"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
              >
                <Terminal className="size-3.5 text-[var(--accent-text)]" />
                <span>Open in Live Console</span>
                <ArrowRight className="size-3.5 text-[var(--accent-text)]" />
              </Link>
            </div>
          </div>
        </div>

        {/* Desktop Non-Touch Measured-Control Ghost Cursor (fades immediately to opacity 0 after pressing real control) */}
        {isDesktopPointer && !reducedMotion && (
          <div
            aria-hidden="true"
            data-testid="demo-ghost-cursor"
            className="pointer-events-none absolute top-0 left-0 z-10 transition-opacity duration-150"
            style={{
              opacity: ghostCoords.visible ? 1 : 0,
              transform: `translate3d(${ghostCoords.x}px, ${ghostCoords.y}px, 0) scale(${ghostCoords.pressed ? 0.88 : 1})`,
              transition:
                'transform var(--dur-base) var(--ease-enter), opacity var(--dur-fast) var(--ease-exit)',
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
