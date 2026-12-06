'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Loader2,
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
import {
  IndexLabelDecode,
  LoomDivider,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import { StudioStoryboardThumb } from '@/components/showcase/StudioStoryboardThumb';
import { TokenizedStreamView } from '@/components/showcase/TokenizedStreamView';
import { Badge } from '@/components/ui/badge';
import {
  buildWorkspaceLaunchUrl,
  MAX_SHOWCASE_PROMPT_LENGTH,
  savePendingLaunchIntent,
} from '@/lib/showcase/launch-intent';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import {
  countBlocksChars,
  sliceStreamBlocks,
  type StreamBlock,
} from '@/lib/showcase/stream-tokens';
import { cn } from '@/lib/utils';
import { DEMO_SCENES, DemoProvider, useDemoStage } from './DemoProvider';

const STAGE_HEIGHT_CLASS = 'h-[560px] sm:h-[540px] lg:h-[516px]';
const TAKEOVER_CUE_STORAGE_KEY = 'looma-stage-takeover-cue-seen';

function buildCustomRouteBlocks(prompt: string): StreamBlock[] {
  const snippet = prompt.length > 84 ? `${prompt.slice(0, 84)}…` : prompt;
  return [
    {
      type: 'heading',
      segments: [{ text: 'Tailored Route Plan', style: 'plain' }],
    },
    {
      type: 'ordered-list',
      items: [
        [
          { text: 'Classified intent:', style: 'bold' },
          { text: ` Matched "${snippet}" via `, style: 'plain' },
          { text: 'gemini-3.5-flash-lite', style: 'code' },
          { text: ' under ', style: 'plain' },
          { text: 'Balanced', style: 'bold' },
          { text: ' policy (', style: 'plain' },
          { text: 'gemini-4-hydrogen', style: 'code' },
          { text: ').', style: 'plain' },
        ],
        [
          { text: 'Structured outline:', style: 'bold' },
          {
            text: ' Organizes key priorities, timing, and clear next steps tailored directly to your prompt.',
            style: 'plain',
          },
        ],
        [
          { text: 'Ready for live workspace:', style: 'bold' },
          {
            text: ' Launch carries this exact prompt into the live console composer as a prefill without auto-sending.',
            style: 'plain',
          },
        ],
      ],
    },
  ];
}

function buildCustomCompareBlocks(prompt: string): {
  laneA: StreamBlock[];
  laneB: StreamBlock[];
} {
  const topic = prompt.length > 64 ? `${prompt.slice(0, 64)}…` : prompt;
  return {
    laneA: [
      {
        type: 'paragraph',
        segments: [
          { text: 'Approach A · Clear & Visual Framing', style: 'bold' },
        ],
      },
      {
        type: 'bullet-list',
        items: [
          [
            {
              text: `Frames "${topic}" with an intuitive mental model before introducing details.`,
              style: 'plain',
            },
          ],
          [
            {
              text: 'Highlights core tradeoffs clearly so newcomers grasp the big picture fast.',
              style: 'plain',
            },
          ],
          [
            {
              text: 'Strong fit when clarity and readability come first.',
              style: 'plain',
            },
          ],
        ],
      },
    ],
    laneB: [
      {
        type: 'paragraph',
        segments: [
          { text: 'Approach B · Minimal & Direct Example', style: 'bold' },
        ],
      },
      {
        type: 'bullet-list',
        items: [
          [
            {
              text: `Walks through "${topic}" using a compact, step-by-step concrete example.`,
              style: 'plain',
            },
          ],
          [
            {
              text: 'Keeps every detail immediately verifiable with zero extra filler.',
              style: 'plain',
            },
          ],
          [
            {
              text: 'Pairs well with Lane A when comparing explanations side by side.',
              style: 'plain',
            },
          ],
        ],
      },
    ],
  };
}

function buildCustomCanvasCode(prompt: string): string {
  const safeTitle = prompt.replace(/[<>]/g, '').slice(0, 28).toUpperCase();
  return `<section class="status-card">
  <header>
    <span>${safeTitle || 'CUSTOM STATUS CARD'}</span>
    <span>CSP SANDBOX · v3</span>
  </header>
  <dl class="metrics">
    <div><dt>Status</dt><dd>On Track</dd></div>
    <div><dt>Mode</dt><dd>Interactive</dd></div>
    <div><dt>Export</dt><dd>Ready</dd></div>
  </dl>
</section>`;
}

/**
 * Local Sandbox badge with calm green pulse + hover/focus tooltip.
 */
function LocalSandboxBadge() {
  const [tipOpen, setTipOpen] = useState(false);

  return (
    <div
      className="relative"
      onMouseEnter={() => setTipOpen(true)}
      onMouseLeave={() => setTipOpen(false)}
    >
      <button
        type="button"
        onFocus={() => setTipOpen(true)}
        onBlur={() => setTipOpen(false)}
        onClick={(e) => {
          e.stopPropagation();
          setTipOpen((v) => !v);
        }}
        aria-describedby={tipOpen ? 'local-sandbox-tooltip' : undefined}
        data-testid="local-sandbox-badge"
        className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-left font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)]"
      >
        <div className="flex items-center justify-between gap-1.5 text-[var(--text-primary)]">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span
              aria-hidden="true"
              className="loom-live-pulse inline-block size-2 shrink-0 rounded-full bg-[var(--status-live)]"
            />
            <span>LOCAL SANDBOX</span>
          </span>
          <ShieldCheck className="size-3.5 shrink-0 text-[var(--status-live)]" />
        </div>
        <div className="mt-1 text-xs text-[var(--text-muted)]">
          Zero network · No keys
        </div>
      </button>

      {tipOpen && (
        <div
          id="local-sandbox-tooltip"
          role="tooltip"
          data-testid="local-sandbox-tooltip"
          className="loom-scene-enter pointer-events-none absolute right-0 bottom-full left-0 z-20 mb-2 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)] shadow-sm"
        >
          Zero network · No keys · Launch prefills only
        </div>
      )}
    </div>
  );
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
      data-rim-card="true"
      className="loom-card-rim overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)]"
    >
      {/* Top Control Strip */}
      <div className="flex flex-col gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 sm:px-4 md:flex-row md:items-center md:justify-between">
        <div className="relative min-w-0 flex-1">
          <div className="flex flex-nowrap items-center gap-1 overflow-hidden pb-1 pr-6 md:pr-0">
            {DEMO_SCENES.map((scene, idx) => (
              <span
                key={scene.id}
                className={cn(
                  'inline-flex min-h-[40px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-xs font-medium sm:min-h-[36px]',
                  idx === 0
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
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
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--bg-subtle)] via-[var(--bg-subtle)]/80 to-transparent md:hidden"
          />
        </div>

        <div className="flex min-h-[32px] shrink-0 items-center justify-between gap-2 md:justify-end">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs font-medium text-[var(--text-primary)]">
            <Pause className="size-3 text-[var(--accent-primary)]" />
            <span>Pause</span>
          </span>
          <Badge
            variant="outline"
            className="border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] font-mono text-xs font-semibold tracking-wider uppercase text-[var(--accent-text)]"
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

      {/* Fixed-Height Stage Body */}
      <div
        className={cn(
          'grid bg-[var(--bg-canvas)] lg:grid-cols-[216px_minmax(0,1fr)]',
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
              <div className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                Threads
              </div>
              {DEMO_SCENES.map((scene, idx) => (
                <div
                  key={scene.id}
                  className={cn(
                    'rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap',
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

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-xs text-[var(--text-secondary)]">
            <div className="flex items-center justify-between text-[var(--text-primary)]">
              <span className="font-semibold">LOCAL SANDBOX</span>
              <ShieldCheck className="size-3.5 text-[var(--status-live)]" />
            </div>
            <div className="mt-1 text-xs text-[var(--text-muted)]">
              Zero network · No keys
            </div>
          </div>
        </aside>

        <div className="flex h-full min-h-0 min-w-0 flex-col p-3.5 sm:p-5">
          {/* Subheader */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5 md:flex-nowrap">
            <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-mono text-xs text-[var(--text-secondary)]">
              <Route className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span className="truncate font-semibold text-[var(--text-primary)]">
                {scene01.tabLabel}
              </span>
            </div>
            <div className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-[var(--text-secondary)]">
              sim · {scene01.simLatencyMs}ms · ~{scene01.simTokens} tok · $0.0000
            </div>
          </div>

          {/* Internally scrollable transcript */}
          <div
            role="region"
            tabIndex={0}
            aria-label="Console preview output"
            className="my-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-0.5 focus-visible:rounded-md"
          >
            <div className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] sm:ml-auto sm:max-w-[84%]">
              <div className="mb-0.5 font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                You
              </div>
              {scene01.defaultPrompt}
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)]">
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
              <span className="font-mono text-xs text-[var(--text-muted)]">
                Simulated demo — no network, no keys
              </span>
              <Link
                href={launchHref}
                onClick={() =>
                  savePendingLaunchIntent({
                    mode: scene01.mode,
                    prompt: scene01.defaultPrompt,
                    openCanvas: false,
                    fromShowcase: true,
                    startTour: false,
                    autoSend: false,
                  })
                }
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]"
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

function StageViewportContent({
  inView,
  runwayRef,
}: {
  inView: boolean;
  runwayRef: React.RefObject<HTMLDivElement | null>;
}) {
  const {
    scenes,
    activeSceneIndex,
    activeScene,
    progress,
    isPaused,
    isHoveredOrFocused,
    takeoverActive,
    isSimulatingPulse,
    reducedMotion,
    isDesktopViewport,
    scrollSynced,
    customPrompt,
    submittedCustomPrompt,
    blindVote,
    modelsRevealed,
    canvasVersion,
    selectScene,
    applyScrollScrub,
    togglePaused,
    resumeAutoTour,
    setHoverFocusPause,
    triggerTakeover,
    setCustomPrompt,
    runTakeoverPrompt,
    castBlindVote,
    toggleModelsRevealed,
    setCanvasVersion,
    persistLaunchIntent,
    launchUrl,
  } = useDemoStage();

  const stageRef = useRef<HTMLDivElement | null>(null);
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const simulateBtnRef = useRef<HTMLButtonElement | null>(null);
  const voteABtnRef = useRef<HTMLButtonElement | null>(null);
  const revealBtnRef = useRef<HTMLButtonElement | null>(null);
  const canvasV3BtnRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const autoActionFiredRef = useRef<string>('');

  // Sliding active-tab underline metrics (transform-only: translate3d + scaleX)
  const [tabUnderline, setTabUnderline] = useState<{
    x: number;
    width: number;
    ready: boolean;
  }>({ x: 0, width: 0, ready: false });

  // Settling tabular-nums telemetry on scene switch
  const [settledTelemetry, setSettledTelemetry] = useState<{
    latency: number;
    tokens: number;
  }>({
    latency: activeScene.simLatencyMs,
    tokens: activeScene.simTokens,
  });
  const telemetryRef = useRef(settledTelemetry);

  // 2.5s first-visit inactivity takeover invitation:
  // shows once per session, auto-fades after ~6s, and never returns after pointer/key interaction or scene change
  const [showTakeoverCue, setShowTakeoverCue] = useState(false);
  const [cueFading, setCueFading] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [initialSceneIndex] = useState(activeSceneIndex);
  const sceneChanged = activeSceneIndex !== initialSceneIndex;

  // Screen reader polite announcement ONLY when a scene completes (never mid-stream)
  const [politeSummary, setPoliteSummary] = useState('');
  const lastAnnouncedRef = useRef('');

  const [isDesktopPointer, setIsDesktopPointer] = useState(false);
  const [ghostCoords, setGhostCoords] = useState<{
    x: number;
    y: number;
    visible: boolean;
    pressed: boolean;
  }>({ x: 0, y: 0, visible: false, pressed: false });

  const markInteracted = useCallback(() => {
    setHasInteracted(true);
    setShowTakeoverCue(false);
    setCueFading(false);
    try {
      window.sessionStorage.setItem(TAKEOVER_CUE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  // Any scene transition permanently dismisses the takeover cue and emits a subtle weave pulse on Section 07
  const prevSceneIdxRef = useRef(activeSceneIndex);
  useEffect(() => {
    if (prevSceneIdxRef.current !== activeSceneIndex) {
      prevSceneIdxRef.current = activeSceneIndex;
      if (inView && !reducedMotion) {
        window.dispatchEvent(
          new CustomEvent('looma:weave-scene-pulse', {
            detail: { sceneIndex: activeSceneIndex },
          })
        );
      }
    }
  }, [activeSceneIndex, inView, reducedMotion]);

  useEffect(() => {
    if (!sceneChanged) return;
    try {
      window.sessionStorage.setItem(TAKEOVER_CUE_STORAGE_KEY, '1');
    } catch {
      // ignore
    }
    const id = window.setTimeout(() => {
      setHasInteracted(true);
      setShowTakeoverCue(false);
      setCueFading(false);
    }, 0);
    return () => window.clearTimeout(id);
  }, [sceneChanged]);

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

  // Measure active tab position for transform-only 240ms sliding vermilion underline
  useEffect(() => {
    const measure = () => {
      const btn = tabRefs.current[activeSceneIndex];
      const list = tablistRef.current;
      if (!btn || !list) return;
      setTabUnderline({
        x: btn.offsetLeft,
        width: btn.offsetWidth,
        ready: true,
      });
    };
    measure();
    window.addEventListener('resize', measure, { passive: true });
    return () => window.removeEventListener('resize', measure);
  }, [activeSceneIndex]);

  // Desktop sticky scroll-sync via shared rAF loop (fallback & precision sync paired with CSS scroll rail)
  useEffect(() => {
    if (!scrollSynced) return;
    let lastScrollY = -1;

    return subscribeRaf(() => {
      const runway = runwayRef.current;
      if (!runway) return;
      const currentY = window.scrollY;
      if (currentY === lastScrollY) return;
      lastScrollY = currentY;

      const rect = runway.getBoundingClientRect();
      const stickyOffset = 80;
      const scrollable = Math.max(1, rect.height - window.innerHeight + stickyOffset);
      const passed = stickyOffset - rect.top;

      if (passed >= -24 && passed <= scrollable + 24) {
        const fraction = Math.min(1, Math.max(0, passed / scrollable));
        applyScrollScrub(fraction);
      }
    });
  }, [applyScrollScrub, runwayRef, scrollSynced]);

  // First-visit 2.5s inactivity takeover cue (once per session, auto-fades after ~6s, never returns)
  useEffect(() => {
    if (!inView || takeoverActive || hasInteracted || sceneChanged) return;
    try {
      if (window.sessionStorage.getItem(TAKEOVER_CUE_STORAGE_KEY) === '1') {
        return;
      }
    } catch {
      // ignore
    }

    let fadeTimer: number | undefined;
    let hideTimer: number | undefined;

    const showTimer = window.setTimeout(() => {
      try {
        if (window.sessionStorage.getItem(TAKEOVER_CUE_STORAGE_KEY) === '1') {
          return;
        }
        window.sessionStorage.setItem(TAKEOVER_CUE_STORAGE_KEY, '1');
      } catch {
        // ignore
      }
      setCueFading(false);
      setShowTakeoverCue(true);

      fadeTimer = window.setTimeout(() => {
        setCueFading(true);
      }, 5750);

      hideTimer = window.setTimeout(() => {
        setShowTakeoverCue(false);
        setCueFading(false);
        setHasInteracted(true);
      }, 6000);
    }, 2500);

    return () => {
      window.clearTimeout(showTimer);
      if (fadeTimer !== undefined) window.clearTimeout(fadeTimer);
      if (hideTimer !== undefined) window.clearTimeout(hideTimer);
    };
  }, [hasInteracted, inView, sceneChanged, takeoverActive]);

  // Settle telemetry numbers cleanly over ~220ms on scene switch or wake-up
  useEffect(() => {
    if (!inView) return;
    const targetLatency = activeScene.simLatencyMs;
    const targetTokens = activeScene.simTokens;

    if (reducedMotion) {
      const next = { latency: targetLatency, tokens: targetTokens };
      telemetryRef.current = next;
      const id = window.setTimeout(() => setSettledTelemetry(next), 0);
      return () => window.clearTimeout(id);
    }

    const from = telemetryRef.current;
    const start = performance.now();
    let unsub: (() => void) | null = null;
    unsub = subscribeRaf((now) => {
      const t = Math.min(1, (now - start) / 220);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = {
        latency: Math.round(from.latency + (targetLatency - from.latency) * eased),
        tokens: Math.round(from.tokens + (targetTokens - from.tokens) * eased),
      };
      telemetryRef.current = next;
      setSettledTelemetry(next);
      if (t >= 1) {
        unsub?.();
        unsub = null;
      }
    });

    return () => unsub?.();
  }, [activeScene.simLatencyMs, activeScene.simTokens, inView, reducedMotion]);

  // Strict chronological animation timeline (never stream before typing completes):
  //   0.00 -> 0.06 : Quiet standby + active composer caret
  //   0.06 -> 0.33 : Prompt types cleanly from 0% -> 100%
  //   0.33 -> 0.41 : Routing pulse -> user prompt bubble + classifier step
  //   0.41 -> 0.94 : Assistant streams pre-tokenized segments + telemetry increments
  //   0.94 -> 1.00 : Complete hold beat
  const instantFull = takeoverActive || reducedMotion || !isDesktopViewport;
  const phase: 'focus' | 'typing' | 'routing' | 'streaming' = isSimulatingPulse
    ? 'routing'
    : instantFull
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

  const streamRatio = isSimulatingPulse
    ? 0
    : instantFull
      ? 1
      : progress < 0.41
        ? 0
        : Math.min(1, (progress - 0.41) / 0.51);

  const laneARatio = isSimulatingPulse
    ? 0
    : instantFull
      ? 1
      : Math.min(1, streamRatio * 1.18);
  const laneBRatio = isSimulatingPulse
    ? 0
    : instantFull
      ? 1
      : Math.min(1, Math.max(0, (streamRatio - 0.08) * 1.08));

  // Announce ONLY completed scene summaries politely to assistive tech (never rapid tokens)
  useEffect(() => {
    if (!inView || streamRatio < 0.98) return;
    const key = `${activeScene.id}:${submittedCustomPrompt ?? 'default'}`;
    if (lastAnnouncedRef.current === key) return;
    lastAnnouncedRef.current = key;
    const msg = submittedCustomPrompt
      ? `${activeScene.tabLabel} simulated response ready for your prompt.`
      : activeScene.srSummary;
    const id = window.setTimeout(() => setPoliteSummary(msg), 0);
    return () => window.clearTimeout(id);
  }, [activeScene.id, activeScene.srSummary, activeScene.tabLabel, inView, streamRatio, submittedCustomPrompt]);

  // Measured-control desktop ghost cursor (suppressed during scroll-sync, takeover, pause, or mobile)
  const allowGhost =
    isDesktopPointer &&
    !scrollSynced &&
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

  useEffect(() => {
    if (takeoverActive || reducedMotion || !isDesktopViewport) {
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
    isDesktopViewport,
    progress,
    reducedMotion,
    setCanvasVersion,
    takeoverActive,
    toggleModelsRevealed,
  ]);

  useEffect(() => {
    if (!ghostTarget || !stageRef.current) {
      const id = window.setTimeout(
        () =>
          setGhostCoords((prev) =>
            prev.visible ? { ...prev, visible: false, pressed: false } : prev
          ),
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

  // Pre-tokenized blocks (guaranteed zero raw **, *, or ` mid-stream)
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
      : Math.round(
          settledTelemetry.latency * Math.min(1, streamRatio * 1.35)
        );
  const simTokensNow =
    streamRatio <= 0 ? 0 : Math.round(settledTelemetry.tokens * streamRatio);

  const handleStageTakeover = () => {
    markInteracted();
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
      markInteracted();
      const next = (idx + 1) % scenes.length;
      selectScene(next, true);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      markInteracted();
      const prev = (idx - 1 + scenes.length) % scenes.length;
      selectScene(prev, true);
      tabRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      markInteracted();
      selectScene(0, true);
      tabRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      markInteracted();
      const last = scenes.length - 1;
      selectScene(last, true);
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

  // Scene 01 active executing step index (0: Classify, 1: Route & Guard, 2: Stream)
  const routeActiveStep =
    phase === 'focus' || phase === 'typing'
      ? 0
      : phase === 'routing'
        ? 1
        : streamRatio < 0.99
          ? 2
          : 3;

  return (
    <div
      data-theme-surface
      data-rim-card="true"
      data-in-view={inView ? 'true' : 'false'}
      onPointerDown={markInteracted}
      onMouseEnter={() => setHoverFocusPause(true)}
      onMouseLeave={() => setHoverFocusPause(false)}
      onFocusCapture={() => setHoverFocusPause(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setHoverFocusPause(false);
        }
      }}
      className="loom-card-rim overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)]"
    >
      {/* Top Control Strip: Single Canonical ARIA Tab Strip (scroll-snap + mobile right-edge fade) + Utility Row */}
      <div className="flex flex-col gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 sm:px-4 md:flex-row md:items-center md:justify-between">
        <div className="relative min-w-0 flex-1">
          <div
            ref={tablistRef}
            role="tablist"
            aria-label="Live Console Preview scenes"
            data-testid="demo-scene-tablist"
            className="scrollbar-none relative flex flex-nowrap items-center gap-1 overflow-x-auto pb-1 pr-6 snap-x snap-mandatory md:pr-0"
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
                  onClick={() => {
                    markInteracted();
                    selectScene(idx, true);
                  }}
                  onKeyDown={(e) => {
                    markInteracted();
                    handleTabKeyDown(e, idx);
                  }}
                  data-testid={`demo-scene-tab-${scene.id}`}
                  className={cn(
                    'inline-flex min-h-[40px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
                    selected
                      ? 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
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

            {/* Transform-only Sliding Vermilion Tab Underline (240ms, cubic-bezier(0.22,1,0.36,1)) */}
            {tabUnderline.ready && tabUnderline.width > 0 && (
              <span
                aria-hidden="true"
                data-testid="demo-tab-underline"
                className="pointer-events-none absolute bottom-0 left-0 h-[2px] w-px origin-left bg-[var(--accent-primary)]"
                style={{
                  transform: `translate3d(${tabUnderline.x}px, 0, 0) scaleX(${tabUnderline.width})`,
                  transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
              />
            )}
          </div>
          {/* Subtle mobile right-edge fade cue indicating horizontal scroll-snap tabs */}
          <span
            aria-hidden="true"
            data-testid="demo-tablist-edge-fade"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[var(--bg-subtle)] via-[var(--bg-subtle)]/80 to-transparent md:hidden"
          />
        </div>

        {/* Compact Utility Row: Desktop Pause/Play (hidden below 1024px where tap-to-advance applies) + ONE SIMULATED DEMO badge */}
        <div className="flex min-h-[32px] shrink-0 items-center justify-between gap-2 md:justify-end">
          {isDesktopViewport && !takeoverActive && (
            <button
              type="button"
              onClick={() => {
                markInteracted();
                togglePaused();
              }}
              aria-pressed={isPaused}
              aria-label={
                isPaused ? 'Play scene autoplay' : 'Pause scene autoplay'
              }
              data-testid="demo-autoplay-toggle"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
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

          {!isDesktopViewport && !takeoverActive && (
            <span className="font-mono text-xs text-[var(--text-muted)]">
              Tap tabs to explore
            </span>
          )}

          <Badge
            variant="outline"
            data-testid="stage-c-simulated-badge"
            className="border-[var(--accent-primary)]/45 bg-[var(--bg-surface)] font-mono text-xs font-semibold tracking-wider uppercase text-[var(--accent-text)]"
          >
            SIMULATED DEMO
          </Badge>
        </div>
      </div>

      {/* Segmented 4-Scene Progress Rail (single unified progress system paired with sliding tab underline) */}
      <div
        aria-hidden="true"
        data-scroll-synced={scrollSynced ? 'true' : 'false'}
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
                className="h-full origin-left bg-[var(--accent-fill-strong)] transition-transform duration-75"
                style={{ transform: `scaleX(${Math.max(0, fillPct / 100)})` }}
              />
            </div>
          );
        })}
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
          markInteracted();
          if (e.key !== 'Tab' && !takeoverActive) {
            triggerTakeover();
          }
        }}
        className={cn(
          'relative grid bg-[var(--bg-canvas)] lg:grid-cols-[216px_minmax(0,1fr)]',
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
              <div className="font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                Threads
              </div>
              {scenes.map((scene, idx) => (
                <button
                  key={scene.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    markInteracted();
                    selectScene(idx, true);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-medium whitespace-nowrap transition-colors',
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

          <LocalSandboxBadge />
        </aside>

        {/* Center Stage (Internally Scrollable) + Pinned Bottom Composer Dock */}
        <div className="flex h-full min-h-0 min-w-0 flex-col p-3.5 sm:p-5">
          {/* Scene Subheader: Clean single-row at 1024px+, graceful wrap on 390px (never collapses title) */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--border-hairline)] pb-2 md:flex-nowrap">
            <div
              data-testid="stage-c-subheader-title"
              className="flex min-w-[180px] flex-1 items-center gap-2 overflow-hidden font-mono text-xs text-[var(--text-secondary)]"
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
                <span
                  title={subheaderModels}
                  className="hidden truncate whitespace-nowrap text-[var(--text-muted)] xl:inline"
                >
                  · {subheaderModels}
                </span>
              )}
            </div>

            <div
              data-testid="stage-c-telemetry"
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-xs tabular-nums text-[var(--text-secondary)]"
            >
              <span>sim · {simLatencyNow}ms</span>
              <span aria-hidden="true">·</span>
              <span>~{simTokensNow} tok</span>
              <span aria-hidden="true">·</span>
              <span>$0.0000</span>
              {takeoverActive && (
                <span
                  data-testid="takeover-active-pill"
                  className="ml-0.5 rounded border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-semibold text-[var(--accent-text)]"
                >
                  Interactive
                </span>
              )}
            </div>
          </div>

          {/* Polite Screen-Reader Completed-Scene Announcer ONLY (never rapid token churn) */}
          <p className="sr-only" aria-live="polite" aria-atomic="true">
            {politeSummary}
          </p>

          {/* Internally Scrollable Transcript / Preview Body (cross-fades & slides on scene switch) */}
          <div
            role="region"
            aria-live="off"
            tabIndex={0}
            aria-label="Console preview output"
            className="my-3 min-h-0 flex-1 overflow-y-auto pr-0.5 focus-visible:rounded-md"
          >
            <div key={activeScene.id} className="loom-scene-enter space-y-2.5">
              {showPromptBubble ? (
                <>
                  {/* User Prompt Bubble — full-width on 390px, right-aligned on sm+ */}
                  <div
                    data-testid="stage-c-user-bubble"
                    className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-sm leading-relaxed text-[var(--text-primary)] sm:ml-auto sm:max-w-[84%]"
                  >
                    <div className="mb-0.5 flex items-center justify-between gap-2 font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                      <span>You</span>
                      <span>
                        {submittedCustomPrompt ? 'Custom Prompt' : 'Prompt'}
                      </span>
                    </div>
                    <p>{activeThreadPrompt}</p>
                  </div>

                  {/* Routing Policy Chip + Scene 01 Active Executing Step Highlight */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      data-testid="stage-c-route-chip"
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs transition-colors',
                        phase === 'routing'
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                      )}
                    >
                      {phase === 'routing' ? (
                        <Loader2 className="size-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
                      ) : (
                        <Sparkles className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                      )}
                      <span>
                        {phase === 'routing'
                          ? 'Classifying intent via gemini-3.5-flash-lite…'
                          : activeScene.policyLabel}
                      </span>
                    </span>

                    {activeScene.id === 'route' && (
                      <div
                        data-testid="scene-route-steps"
                        className="flex flex-wrap items-center gap-1.5 font-mono text-xs"
                      >
                        {[
                          { idx: 0, label: '01 Classify' },
                          { idx: 1, label: '02 Route' },
                          { idx: 2, label: '03 Stream' },
                        ].map((step) => {
                          const state =
                            routeActiveStep > step.idx
                              ? 'done'
                              : routeActiveStep === step.idx
                                ? 'active'
                                : 'pending';
                          return (
                            <span
                              key={step.label}
                              data-step-state={state}
                              className={cn(
                                'inline-flex items-center gap-1 rounded border px-2 py-0.5 transition-colors',
                                state === 'active'
                                  ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] font-semibold text-[var(--accent-text)]'
                                  : state === 'done'
                                    ? 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)]'
                              )}
                            >
                              {state === 'done' && (
                                <Check className="size-3 text-[var(--status-live)]" />
                              )}
                              <span>{step.label}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                /* Quiet Architectural Standby State (1px loom standby line) */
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
                            'min-w-0 rounded-lg border bg-[var(--bg-surface)] p-3 transition-colors',
                            blindVote === 'A'
                              ? 'border-[var(--accent-primary)]'
                              : 'border-[var(--border-hairline)]'
                          )}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-xs">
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
                            'min-w-0 rounded-lg border bg-[var(--bg-surface)] p-3 transition-colors',
                            blindVote === 'B'
                              ? 'border-[var(--accent-primary)]'
                              : 'border-[var(--border-hairline)]'
                          )}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-xs">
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
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            ref={voteABtnRef}
                            type="button"
                            onClick={() => {
                              markInteracted();
                              castBlindVote('A');
                            }}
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
                            onClick={() => {
                              markInteracted();
                              castBlindVote('B');
                            }}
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
                          onClick={() => {
                            markInteracted();
                            toggleModelsRevealed();
                          }}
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
                      <div className="min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-xs"
                        >
                          <div className="flex items-center gap-1">
                            <GitBranch className="size-3 text-[var(--accent-primary)]" />
                            <button
                              type="button"
                              onClick={() => {
                                markInteracted();
                                setCanvasVersion('v2');
                              }}
                              className={cn(
                                'rounded border px-1.5 py-0.5 text-xs transition-colors',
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
                              onClick={() => {
                                markInteracted();
                                setCanvasVersion('v3');
                              }}
                              data-testid="canvas-version-v3"
                              data-ghost-pressed={
                                ghostTarget === 'canvas-v3' && ghostPressed
                                  ? 'true'
                                  : undefined
                              }
                              className={cn(
                                'rounded border px-1.5 py-0.5 text-xs transition-colors',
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
                        <pre
                          tabIndex={0}
                          className="overflow-x-auto font-mono text-xs leading-relaxed text-[var(--text-secondary)]"
                        >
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

                      <div className="flex min-w-0 flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5">
                        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2 font-mono text-xs uppercase tracking-wider text-[var(--text-secondary)]">
                          <span className="truncate font-semibold text-[var(--text-primary)]">
                            {submittedCustomPrompt
                              ? 'Custom Status Card'
                              : 'Weekly Status · Q2'}
                          </span>
                          <span className="shrink-0 font-semibold text-[var(--status-live)]">
                            {canvasVersion === 'v2' ? 'DRAFT · v2' : 'ON TRACK'}
                          </span>
                        </div>
                        <div className="my-3 grid grid-cols-3 gap-2 text-center font-mono">
                          <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                            <div className="text-xs text-[var(--text-muted)]">
                              Shipped
                            </div>
                            <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                              {canvasVersion === 'v2' ? '3 / 5' : '4 / 5'}
                            </div>
                          </div>
                          <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                            <div className="text-xs text-[var(--text-muted)]">
                              Blockers
                            </div>
                            <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                              {canvasVersion === 'v2' ? '1 Open' : '0 Open'}
                            </div>
                          </div>
                          <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2">
                            <div className="text-xs text-[var(--text-muted)]">
                              Check-in
                            </div>
                            <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--accent-text)]">
                              Fri 10:00
                            </div>
                          </div>
                        </div>
                        <div className="font-mono text-xs text-[var(--text-muted)]">
                          Sandboxed HTML preview · Versioned snapshots · Share ready
                        </div>
                      </div>
                    </div>
                  )}

                  {activeScene.id === 'studio' && (
                    <div className="grid gap-2.5 md:grid-cols-2">
                      <div className="min-w-0 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                        <div className="mb-2 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5 font-mono text-xs">
                          <span className="font-semibold text-[var(--text-primary)]">
                            Kling Queue · kling-v1.6
                          </span>
                          <span className="text-[var(--text-muted)]">
                            Storyboard
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2 font-mono text-xs">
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
                                className="min-w-0 space-y-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="truncate text-[var(--text-primary)]">
                                    {item.label}
                                  </span>
                                  <span
                                    className={
                                      ready
                                        ? 'shrink-0 text-[var(--status-live)]'
                                        : 'shrink-0 text-[var(--text-muted)]'
                                    }
                                  >
                                    {ready ? 'Ready' : 'Queued'}
                                  </span>
                                </div>
                                <StudioStoryboardThumb
                                  variant={item.variant}
                                  className="aspect-[2/1] w-full"
                                  showTimecode={false}
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex min-w-0 flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border-hairline)] pb-1.5 font-mono text-xs">
                          <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                            <KeyRound className="size-3.5 text-[var(--accent-primary)]" />
                            BYOK Vault
                          </span>
                          <span className="flex items-center gap-1 text-[var(--status-live)]">
                            <ShieldCheck className="size-3.5" />
                            AES-256-GCM
                          </span>
                        </div>

                        <div className="space-y-2 font-mono text-xs">
                          <div className="flex items-center justify-between gap-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
                            <span className="tabular-nums text-[var(--text-primary)]">
                              gsk_••••••••4a9f
                            </span>
                            <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-xs font-semibold text-[var(--status-live)]">
                              <Check className="size-3" />
                              Tested
                            </span>
                          </div>

                          <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-[var(--text-secondary)]">
                                Daily USD Cap
                              </span>
                              <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                                $1.42 / $10.00
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                              <div
                                className="h-full origin-left bg-[var(--accent-fill-strong)] transition-transform duration-150"
                                style={{
                                  transform: `scaleX(${Math.max(0.14, 0.142 * streamRatio)})`,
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
          </div>

          {/* 2.5s First-Visit Inactivity Takeover Cue (once per session, auto-fades after ~6s, never returns on interaction or scene change) */}
          {showTakeoverCue && !takeoverActive && !hasInteracted && !sceneChanged && (
            <div className="mb-2 flex justify-center">
              <button
                type="button"
                data-testid="takeover-cue"
                data-fading={cueFading ? 'true' : 'false'}
                onClick={(e) => {
                  e.stopPropagation();
                  handleStageTakeover();
                }}
                className={cn(
                  'loom-scene-enter inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-primary)]/70 bg-[var(--bg-surface)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-primary)] shadow-xs transition-[opacity,background-color] duration-200 hover:bg-[var(--bg-subtle)]',
                  cueFading && 'opacity-0'
                )}
              >
                <Sparkles className="size-3 text-[var(--accent-primary)]" />
                <span>Click or press any key to take over</span>
              </button>
            </div>
          )}

          {/* Pinned Bottom Composer Dock */}
          <div className="shrink-0 space-y-2 border-t border-[var(--border-hairline)] pt-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                markInteracted();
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
                    markInteracted();
                    if (!takeoverActive) triggerTakeover();
                  }}
                  onChange={(e) => {
                    markInteracted();
                    if (!takeoverActive) triggerTakeover();
                    setCustomPrompt(e.target.value);
                  }}
                  placeholder="Click or type to take over the console..."
                  data-testid="stage-c-composer-input"
                  className={cn(
                    'h-10 w-full min-w-0 overflow-hidden text-ellipsis rounded-lg border bg-[var(--bg-surface)] pr-7 pl-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-[border-color,box-shadow] focus:border-[var(--accent-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]/25',
                    phase === 'focus' || phase === 'typing'
                      ? 'border-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)]'
                  )}
                />
                {inView &&
                  (phase === 'focus' || phase === 'typing') &&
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
                  isSimulatingPulse ||
                    phase === 'routing' ||
                    (ghostTarget === 'simulate' && ghostPressed)
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
                )}
              >
                {isSimulatingPulse ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin text-[var(--accent-primary)]" />
                    <span>Routing…</span>
                  </>
                ) : (
                  <>
                    <span>Simulate</span>
                    <CornerDownLeft className="size-3.5 text-[var(--accent-primary)]" />
                  </>
                )}
              </button>
            </form>

            {/* Footer: Honest Note + Resume Auto-Tour (on takeover) + Open in Live Console (bordered secondary -> filled vermilion after takeover) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-[var(--text-muted)]">
                Simulated demo — no network, no keys
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {takeoverActive && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      resumeAutoTour();
                    }}
                    data-testid="resume-auto-tour"
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1 font-mono text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <RotateCcw className="size-3 text-[var(--accent-text)]" />
                    <span>Resume Auto-Tour</span>
                  </button>
                )}

                <Link
                  href={launchUrl}
                  onClick={(e) => {
                    e.stopPropagation();
                    persistLaunchIntent();
                  }}
                  data-testid="open-in-live-console-link"
                  data-variant={takeoverActive ? 'primary' : 'secondary'}
                  className={cn(
                    'loom-btn inline-flex min-h-[36px] items-center gap-1.5 border px-3 py-1 text-xs font-semibold transition-colors',
                    takeoverActive
                      ? 'border-transparent bg-[var(--accent-fill-strong)] text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)]'
                      : 'loom-btn-secondary border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] hover:bg-[var(--bg-subtle)]'
                  )}
                >
                  <Terminal
                    className={cn(
                      'size-3.5',
                      takeoverActive
                        ? 'text-[var(--accent-ink)]'
                        : 'text-[var(--accent-text)]'
                    )}
                  />
                  <span>Open in Live Console</span>
                  <ArrowRight
                    className={cn(
                      'loom-btn-arrow size-3.5',
                      takeoverActive
                        ? 'text-[var(--accent-ink)]'
                        : 'text-[var(--accent-text)]'
                    )}
                  />
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop Non-Touch Measured-Control Ghost Cursor */}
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
  const runwayRef = useRef<HTMLDivElement | null>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [inView, setInView] = useState(false);
  const [deckAwake, setDeckAwake] = useState(false);

  // Hydrate early (800px rootMargin) while rendering pixel-identical static Scene 01 shell before hydration (CLS = 0)
  // Wake composer & segmented rail ONLY after the console frame finishes its 0.965 -> 1.0 deck arrival scale!
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver !== 'function') {
      const id = window.setTimeout(() => {
        setNearViewport(true);
        setInView(true);
        setDeckAwake(true);
      }, 0);
      return () => window.clearTimeout(id);
    }

    let wakeTimer: number | null = null;
    const handleDeckEnter = (event: Event) => {
      const passed = (event as CustomEvent<{ passed?: boolean }>).detail?.passed;
      if (passed || isStaticMotionPreferred()) {
        setDeckAwake(true);
        return;
      }
      wakeTimer = window.setTimeout(() => {
        setDeckAwake(true);
      }, 480);
    };

    const existingState = el.getAttribute('data-deck-state');
    if (
      existingState === 'entered' ||
      existingState === 'passed' ||
      isStaticMotionPreferred()
    ) {
      wakeTimer = window.setTimeout(() => setDeckAwake(true), 0);
    } else {
      el.addEventListener('looma:deck-enter', handleDeckEnter, { once: true });
    }

    const hydrateObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setNearViewport(true);
        }
      },
      { rootMargin: '800px 0px 800px 0px', threshold: 0.01 }
    );

    const wakeObserver = new IntersectionObserver(
      (entries) => {
        setInView(Boolean(entries[0]?.isIntersecting));
      },
      { threshold: 0.15 }
    );

    hydrateObserver.observe(el);
    wakeObserver.observe(el);
    return () => {
      el.removeEventListener('looma:deck-enter', handleDeckEnter);
      if (wakeTimer !== null) window.clearTimeout(wakeTimer);
      hydrateObserver.disconnect();
      wakeObserver.disconnect();
    };
  }, []);

  return (
    <div className="relative z-10 mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8">
      <section
        ref={sectionRef}
        id="live-console-preview"
        data-deck-section="true"
        aria-labelledby="section-console-preview-heading"
        className="scroll-mt-20 py-20 lg:py-28"
      >
        <div
          ref={runwayRef}
          data-testid="live-console-sticky-frame"
        >
          <LoomDivider className="mb-10" />

          <div className="mb-5 flex flex-col justify-between gap-3 lg:flex-row lg:items-end lg:gap-8">
            <div data-readable="true">
              <IndexLabelDecode text="07 · LIVE CONSOLE PREVIEW / QUICK LAUNCH" />
              <h2
                id="section-console-preview-heading"
                className="loom-line-mask mt-2 max-w-[24ch] text-balance text-2xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-3xl"
              >
                <span className="loom-deck-headline">
                  Test the console before signing in.
                </span>
              </h2>
            </div>
            <p
              data-readable="true"
              className="loom-deck-body max-w-[52ch] text-balance text-sm leading-[1.52] text-[var(--text-secondary)] lg:text-right"
            >
              Switch through Auto-Route, Parallel Compare, Living Canvas, and
              Media Studio — or click inside to take over with your own prompt.
            </p>
          </div>

          <div className="loom-console-deck">
            {nearViewport ? (
              <DemoProvider active={inView && deckAwake} scrollSyncEnabled={false}>
                <StageViewportContent inView={inView && deckAwake} runwayRef={runwayRef} />
              </DemoProvider>
            ) : (
              <StaticScene01Poster />
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
