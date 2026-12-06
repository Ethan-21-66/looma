'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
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
import { cn } from '@/lib/utils';

const STUDIO_CYCLE_MS = 3800;

const FRAMES = [
  {
    id: 'frame-01',
    label: 'FRAME 01',
    mode: 'Text to Image',
    timecode: '00:00:01:08',
    startAt: 0.0,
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
  const sectionRef = useRef<HTMLElement | null>(null);
  const [hasEntered, setHasEntered] = useState(false);
  const [inViewport, setInViewport] = useState(false);
  const [progress, setProgress] = useState(1);
  const [runId, setRunId] = useState(0);
  const [sentToChat, setSentToChat] = useState(false);
  const [threadKey, setThreadKey] = useState(0);
  const [openedCanvas, setOpenedCanvas] = useState(false);
  const chatTimerRef = useRef<number | null>(null);
  const canvasTimerRef = useRef<number | null>(null);

  // Trigger filmstrip reel advance ONLY once Deck 05 arrives; pause idle Ready reticle pulse offscreen
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    const triggerEnter = () => setHasEntered(true);
    const state = el.getAttribute('data-deck-state');
    if (state === 'entered' || state === 'passed' || isStaticMotionPreferred()) {
      const id = window.setTimeout(triggerEnter, 0);
      return () => window.clearTimeout(id);
    }

    el.addEventListener('looma:deck-enter', triggerEnter, { once: true });
    return () => el.removeEventListener('looma:deck-enter', triggerEnter);
  }, []);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver !== 'function') return;
    const visObserver = new IntersectionObserver(
      (entries) => setInViewport(Boolean(entries[0]?.isIntersecting)),
      { threshold: 0.1 }
    );
    visObserver.observe(el);
    return () => visObserver.disconnect();
  }, []);

  useEffect(() => {
    if (!hasEntered) return;
    if (isStaticMotionPreferred()) {
      const id = window.setTimeout(() => setProgress(1), 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    const startDelay = runId === 0 ? 340 : 0;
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
  }, [hasEntered, runId]);

  useEffect(() => {
    return () => {
      if (chatTimerRef.current !== null) window.clearTimeout(chatTimerRef.current);
      if (canvasTimerRef.current !== null)
        window.clearTimeout(canvasTimerRef.current);
    };
  }, []);

  const handleSendToChat = () => {
    setSentToChat(true);
    setThreadKey((k) => k + 1);
    if (chatTimerRef.current !== null) window.clearTimeout(chatTimerRef.current);
    chatTimerRef.current = window.setTimeout(() => {
      setSentToChat(false);
      chatTimerRef.current = null;
    }, 1800);
  };

  const handleOpenCanvas = () => {
    setOpenedCanvas(true);
    if (canvasTimerRef.current !== null)
      window.clearTimeout(canvasTimerRef.current);
    canvasTimerRef.current = window.setTimeout(() => {
      setOpenedCanvas(false);
      canvasTimerRef.current = null;
    }, 1800);
  };

  const studioCaption =
    progress < 0.42
      ? 'Frame 01 generating (Text to Image) — Frames 02 & 03 queued idempotently.'
      : progress < 0.74
        ? 'Frame 01 ready · Frame 02 generating (Image to Video) with reusable camera preset.'
        : progress < 0.98
          ? 'Frames 01–02 ready · Frame 03 generating (Camera Dolly) for thread handoff.'
          : 'All 3 storyboard frames ready — send directly to Chat or open inside Living Canvas.';

  return (
    <section
      ref={sectionRef}
      id="studio"
      data-deck-section="true"
      aria-labelledby="section-studio-heading"
      className="relative z-10 scroll-mt-20 py-20 lg:py-28"
    >
      <div>
        <LoomDivider className="mb-10" />

        {/* Split Header Above Full-Width Architectural Filmstrip */}
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-12">
          <div data-readable="true">
            <IndexLabelDecode text="05 · STUDIO" />
            <h2
              id="section-studio-heading"
              className="loom-line-mask mt-3 max-w-[24ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              <span className="loom-deck-headline">
                Async image and video generation, wired straight into your thread.
              </span>
            </h2>
          </div>

          <p
            data-readable="true"
            className="loom-deck-body max-w-[62ch] text-[15px] leading-[1.58] text-[var(--text-secondary)] lg:justify-self-end"
          >
            Queue Text-to-Image and Image-to-Video jobs through Kling AI Studio
            (kling-v1.6) with idempotent submissions, reusable settings,
            favorites, and one-click handoff into Chat or Canvas.
          </p>
        </div>

        {/* Full-Width Architectural Filmstrip Card */}
        <div
          data-weave-anchor="studio"
          data-rim-card="true"
          className="loom-card-rim loom-deck-card mt-8 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6"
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
                onClick={() => setRunId((r) => r + 1)}
                data-testid="studio-replay-btn"
                className="inline-flex min-h-[32px] items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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

          {/* Top Film-Strip Perforation Ticks (glide horizontally on arrival) */}
          <div
            aria-hidden="true"
            className="loom-studio-sprockets mt-3 flex items-center justify-between gap-1 overflow-hidden px-1"
          >
            {Array.from({ length: 24 }).map((_, i) => (
              <span
                key={`perf-top-${i}`}
                className="h-1.5 w-3 shrink-0 rounded-[1px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
              />
            ))}
          </div>

          {/* 3 Blueprint Storyboard Frames (right->left 36px slide, 90ms stagger + calm Ready reticle breath) */}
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
                progress >= 0.99 && idx === 2 && inViewport;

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
                      <span
                        aria-hidden="true"
                        className="loom-studio-scanline pointer-events-none absolute inset-x-0 top-0 h-[1.5px] bg-[var(--accent-primary)]"
                      />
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

                  {/* Thin Progress-Bar Shimmer ONLY while Generating */}
                  <div className="relative h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                    <div
                      className={cn(
                        'h-full transition-[width] duration-100',
                        status === 'Ready'
                          ? 'bg-[var(--status-live)]'
                          : 'bg-[var(--accent-fill-strong)]'
                      )}
                      style={{ width: `${Math.max(4, fillPct)}%` }}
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
            className="loom-studio-sprockets mb-4 flex items-center justify-between gap-1 overflow-hidden px-1"
          >
            {Array.from({ length: 24 }).map((_, i) => (
              <span
                key={`perf-bot-${i}`}
                className="h-1.5 w-3 shrink-0 rounded-[1px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)]"
              />
            ))}
          </div>

          {/* Interactive Handoff Rail: Send to Chat (hairline vermilion thread draw-in) + Open in Canvas */}
          <div className="flex flex-col gap-3 border-t border-[var(--border-hairline)] pt-4 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSendToChat}
                data-testid="studio-send-to-chat"
                className="loom-btn loom-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 font-mono text-xs font-semibold text-[var(--text-primary)]"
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

              {/* Hairline Vermilion Thread connecting Send to Chat -> Chat Thread badge */}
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
                {sentToChat && (
                  <path
                    key={`thread-${threadKey}`}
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
                  sentToChat
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                )}
              >
                <MessageSquare className="size-3.5 text-[var(--accent-primary)]" />
                <span>{sentToChat ? 'Attached to Thread' : 'Chat Thread'}</span>
              </span>

              <button
                type="button"
                onClick={handleOpenCanvas}
                data-testid="studio-open-canvas"
                className="loom-btn loom-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3.5 font-mono text-xs font-semibold text-[var(--text-primary)]"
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
