'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  MessageSquare,
  PanelRight,
  RotateCcw,
  Send,
  Video,
} from 'lucide-react';
import {
  IndexLabelDecode,
  LoomDivider,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import { StudioStoryboardThumb } from '@/components/showcase/StudioStoryboardThumb';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import { useBidirectionalDeckDemo } from '@/lib/showcase/use-deck-demo';
import { cn } from '@/lib/utils';

const STUDIO_CYCLE_MS = 3400;

const FRAMES = [
  {
    id: 'frame-01',
    label: 'FRAME 01',
    mode: 'Text to Image',
    timecode: '00:00:01:08',
    startAt: 0.02,
    endAt: 0.42,
    variant: 0 as const,
  },
  {
    id: 'frame-02',
    label: 'FRAME 02',
    mode: 'Image to Video',
    timecode: '00:00:04:12',
    startAt: 0.28,
    endAt: 0.74,
    variant: 1 as const,
  },
  {
    id: 'frame-03',
    label: 'FRAME 03',
    mode: 'Camera Dolly',
    timecode: '00:00:08:20',
    startAt: 0.56,
    endAt: 0.98,
    variant: 2 as const,
  },
] as const;

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export function StudioSection() {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [userInteracted, setUserInteracted] = useState(false);
  const { isFocused, playKey, staticMode, triggerReplay } =
    useBidirectionalDeckDemo(cardRef, userInteracted);

  // Armed at frame 0 (Queued) until >= 45% visible
  const [progress, setProgress] = useState(0);
  const [manualRunId, setManualRunId] = useState(0);
  const [sentToChat, setSentToChat] = useState(false);
  const [threadKey, setThreadKey] = useState(0);
  const [openedCanvas, setOpenedCanvas] = useState(false);
  const [canvasThreadKey, setCanvasThreadKey] = useState(0);
  const chatTimerRef = useRef<number | null>(null);
  const canvasTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isFocused && !userInteracted) {
      const resetId = window.setTimeout(() => setProgress(0), 0);
      return () => window.clearTimeout(resetId);
    }

    if (staticMode || isStaticMotionPreferred()) {
      const id = window.setTimeout(() => setProgress(1), 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    const startDelay = manualRunId === 0 ? 220 : 0;
    const initId = window.setTimeout(() => {
      if (!cancelled) setProgress(0);
    }, 0);

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      const start = performance.now();
      unsub = subscribeRaf((now) => {
        if (cancelled) return;
        const next = Math.min(1, (now - start) / STUDIO_CYCLE_MS);
        setProgress(next);
        if (next >= 1) {
          unsub?.();
          unsub = null;
        }
      });
    }, startDelay);

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      window.clearTimeout(delayTimer);
      unsub?.();
    };
  }, [isFocused, manualRunId, playKey, staticMode, userInteracted]);

  useEffect(() => {
    return () => {
      if (chatTimerRef.current !== null) window.clearTimeout(chatTimerRef.current);
      if (canvasTimerRef.current !== null)
        window.clearTimeout(canvasTimerRef.current);
    };
  }, []);

  const handleSendToChat = () => {
    setUserInteracted(true);
    setSentToChat(true);
    setThreadKey((k) => k + 1);
    if (chatTimerRef.current !== null) window.clearTimeout(chatTimerRef.current);
    chatTimerRef.current = window.setTimeout(() => {
      setSentToChat(false);
      chatTimerRef.current = null;
    }, 1800);
  };

  const handleOpenCanvas = () => {
    setUserInteracted(true);
    setOpenedCanvas(true);
    setCanvasThreadKey((k) => k + 1);
    if (canvasTimerRef.current !== null)
      window.clearTimeout(canvasTimerRef.current);
    canvasTimerRef.current = window.setTimeout(() => {
      setOpenedCanvas(false);
      canvasTimerRef.current = null;
    }, 1800);
  };

  const handleReplay = () => {
    setManualRunId((r) => r + 1);
    triggerReplay();
  };

  const studioCaption =
    progress <= 0.02
      ? 'Filmstrip armed · 3 storyboard jobs queued idempotently on kling-v1.6.'
      : progress < 0.42
        ? 'Frame 01 generating (Text to Image) — Frames 02 & 03 queued idempotently.'
        : progress < 0.74
          ? 'Frame 01 ready · Frame 02 generating (Image to Video) with reusable camera preset.'
          : progress < 0.98
            ? 'Frames 01–02 ready · Frame 03 generating (Camera Dolly) for thread handoff.'
            : 'All 3 storyboard frames ready — send directly to Chat or open inside Living Canvas.';

  const sprocketShiftPx = Math.round((1 - progress) * 18);

  return (
    <section
      id="studio"
      data-scroll-deck="true"
      data-scroll-deck-kind="feature"
      aria-labelledby="section-studio-heading"
      className="relative z-10 scroll-mt-20 py-14 lg:py-16"
    >
      <div
        data-deck-surface="true"
        data-demo-focused={isFocused || userInteracted ? 'true' : 'false'}
        className="loom-scroll-deck-surface"
      >
        <LoomDivider className="mb-8" />

        {/* Split Header Above Full-Width Architectural Filmstrip */}
        <div className="grid items-end gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
          <div data-readable="true">
            <IndexLabelDecode text="05 · STUDIO" />
            <h2
              id="section-studio-heading"
              className="mt-2.5 max-w-[24ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              Generate images and video inside your thread.
            </h2>
          </div>

          <p
            data-readable="true"
            className="max-w-[54ch] text-[15px] leading-[1.58] text-[var(--text-secondary)] lg:justify-self-end"
          >
            Queue image and video shots without leaving your workspace. Send
            finished frames straight back into Chat or Living Canvas.
          </p>
        </div>

        {/* Full-Width Architectural Filmstrip Card */}
        <div
          ref={cardRef}
          data-weave-anchor="studio"
          data-rim-card="true"
          className="loom-card-rim loom-deck-card mt-6 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5"
        >
          {/* Filmstrip Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3.5">
            <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
              <Video className="size-4 text-[var(--accent-primary)]" />
              <span>Kling AI Filmstrip · kling-v1.6</span>
            </div>

            <div className="flex items-center gap-2 font-mono text-xs">
              <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[var(--text-secondary)]">
                Idempotent queue
              </span>
              <button
                type="button"
                onClick={handleReplay}
                data-testid="studio-replay-btn"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[32px] sm:px-2.5"
              >
                <RotateCcw className="size-3.5" />
                <span>Replay</span>
              </button>
            </div>
          </div>

          {/* 1-Line Guided Queue Status Caption */}
          <p
            data-testid="studio-caption"
            className="mt-3 font-mono text-xs text-[var(--text-secondary)]"
          >
            {studioCaption}
          </p>

          {/* Top Film-Strip Perforation Ticks (subtly moving horizontally with reel advance) */}
          <div
            aria-hidden="true"
            className="mt-3 overflow-hidden px-1"
          >
            <div
              className="loom-studio-sprockets flex items-center justify-between gap-1 will-change-transform"
              style={{ transform: `translate3d(${sprocketShiftPx}px, 0, 0)` }}
            >
              {Array.from({ length: 24 }).map((_, i) => (
                <span
                  key={`perf-top-${i}`}
                  className="h-1.5 w-3 shrink-0 rounded-[1px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                />
              ))}
            </div>
          </div>

          {/* 3 Blueprint Storyboard Frames (translateX(40px -> 0), 85ms stagger + calm Ready reticle paused offscreen) */}
          <div className="my-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            {FRAMES.map((item, idx) => {
              const rawLocal =
                (progress - item.startAt) /
                Math.max(0.01, item.endAt - item.startAt);
              const clamped = Math.min(1, Math.max(0, rawLocal));
              const fillPct = Math.round(easeOutCubic(clamped) * 100);
              const status: 'Queued' | 'Generating' | 'Ready' =
                clamped <= 0.02
                  ? 'Queued'
                  : clamped >= 1
                    ? 'Ready'
                    : 'Generating';
              const isHeroReadyFrame =
                progress >= 0.99 && idx === 2 && isFocused;

              return (
                <div
                  key={item.id}
                  data-testid={`studio-${item.id}`}
                  data-status={status.toLowerCase()}
                  style={{ ['--frame-i' as string]: idx }}
                  className={cn(
                    'loom-studio-frame flex min-w-0 flex-col justify-between gap-2.5 rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-3',
                    status === 'Generating' || isHeroReadyFrame
                      ? 'border-[var(--accent-primary)]/75'
                      : 'border-[var(--border-hairline)]'
                  )}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <span>{item.label}</span>
                      {isHeroReadyFrame && (
                        <span
                          aria-hidden="true"
                          className="loom-studio-reticle-pulse size-1.5 rounded-full bg-[var(--accent-primary)]"
                        />
                      )}
                    </span>
                    <span
                      className={cn(
                        'font-medium tabular-nums',
                        status === 'Ready'
                          ? 'text-[var(--status-live)]'
                          : status === 'Generating'
                            ? 'text-[var(--accent-text)]'
                            : 'text-[var(--text-muted)]'
                      )}
                    >
                      {status}
                    </span>
                  </div>

                  <div className="relative overflow-hidden rounded-[6px]">
                    <StudioStoryboardThumb
                      variant={item.variant}
                      className="aspect-[2/1] w-full"
                      showTimecode
                    />
                    {status === 'Generating' && (
                      <>
                        <span
                          aria-hidden="true"
                          className="loom-studio-scanline pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-[var(--accent-primary)]"
                        />
                        <Crosshair
                          aria-hidden="true"
                          className="pointer-events-none absolute top-2 right-2 size-3.5 text-[var(--accent-primary)] opacity-80"
                        />
                      </>
                    )}
                    {isHeroReadyFrame && (
                      <span
                        aria-hidden="true"
                        className="loom-studio-reticle-pulse pointer-events-none absolute inset-1.5 rounded-[4px] border border-[var(--accent-primary)]/45"
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between font-mono text-xs text-[var(--text-muted)]">
                    <span>{item.mode}</span>
                    <span className="tabular-nums">{fillPct}%</span>
                  </div>

                  {/* Thin Progress-Bar Fill + Shimmer while Generating */}
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                    <div
                      className={cn(
                        'h-full transition-[width] duration-100',
                        status === 'Ready'
                          ? 'bg-[var(--status-live)]'
                          : 'bg-[var(--accent-fill-strong)]'
                      )}
                      style={{ width: `${fillPct}%` }}
                    />
                    {status === 'Generating' && (
                      <span
                        aria-hidden="true"
                        className="loom-bar-shimmer absolute inset-y-0 left-0 w-1/3 bg-[var(--text-primary)]/40"
                      />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Film-Strip Perforation Ticks */}
          <div
            aria-hidden="true"
            className="mb-4 overflow-hidden px-1"
          >
            <div
              className="loom-studio-sprockets flex items-center justify-between gap-1 will-change-transform"
              style={{ transform: `translate3d(${-sprocketShiftPx}px, 0, 0)` }}
            >
              {Array.from({ length: 24 }).map((_, i) => (
                <span
                  key={`perf-bot-${i}`}
                  className="h-1.5 w-3 shrink-0 rounded-[1px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
                />
              ))}
            </div>
          </div>

          {/* Interactive Handoff Rail: Send to Chat + Open in Canvas (both fire hairline thread pulses) */}
          <div className="flex flex-col gap-3 border-t border-[var(--border-hairline)] pt-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSendToChat}
                data-testid="studio-send-to-chat"
                className="loom-btn loom-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 font-mono text-xs font-semibold text-[var(--text-primary)] sm:min-h-[38px]"
              >
                {sentToChat ? (
                  <>
                    <Check className="size-3.5 text-[var(--status-live)]" />
                    <span className="text-[var(--status-live)]">
                      Sent to Chat
                    </span>
                  </>
                ) : (
                  <>
                    <Send className="size-3.5 text-[var(--accent-primary)]" />
                    <span>Send to Chat</span>
                  </>
                )}
              </button>

              {/* Hairline Vermilion Thread connecting Send to Chat / Open in Canvas */}
              <svg
                viewBox="0 0 84 16"
                fill="none"
                aria-hidden="true"
                className="hidden h-4 w-20 sm:block"
              >
                <path
                  d="M2 8 H82"
                  stroke="var(--border-hairline)"
                  strokeWidth="1"
                />
                {(sentToChat || openedCanvas) && (
                  <path
                    key={`thread-${threadKey}-${canvasThreadKey}`}
                    d="M2 8 H82"
                    stroke="var(--accent-primary)"
                    strokeWidth="1.5"
                    className="loom-thread-draw"
                  />
                )}
              </svg>

              <span
                data-testid="studio-chat-badge"
                className={cn(
                  'inline-flex min-h-[38px] items-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs transition-colors',
                  sentToChat || openedCanvas
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                )}
              >
                <MessageSquare className="size-3.5 text-[var(--accent-primary)]" />
                <span>
                  {sentToChat
                    ? 'Attached to Thread'
                    : openedCanvas
                      ? 'Mounted in Canvas'
                      : 'Chat Thread'}
                </span>
              </span>

              <button
                type="button"
                onClick={handleOpenCanvas}
                data-testid="studio-open-canvas"
                className="loom-btn loom-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 font-mono text-xs font-semibold text-[var(--text-primary)] sm:min-h-[38px]"
              >
                {openedCanvas ? (
                  <>
                    <Check className="size-3.5 text-[var(--status-live)]" />
                    <span className="text-[var(--status-live)]">
                      Opened in Canvas
                    </span>
                  </>
                ) : (
                  <>
                    <PanelRight className="size-3.5 text-[var(--accent-primary)]" />
                    <span>Open in Canvas</span>
                  </>
                )}
              </button>
            </div>

            <span className="font-mono text-xs text-[var(--text-muted)]">
              Simulated demo — no network, no keys
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
