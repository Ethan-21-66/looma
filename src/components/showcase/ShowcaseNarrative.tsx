'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Columns2,
  EyeOff,
  GitBranch,
  KeyRound,
  Layers,
  Lock,
  PanelRight,
  Route,
  Scale,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { StudioStoryboardThumb } from './StudioStoryboardThumb';

const ROUTING_POLICIES = [
  'Balanced',
  'Fastest',
  'Cheapest',
  'Privacy-First',
] as const;

const LANE_A_TEXT =
  'Enforces per-tenant concurrency leases with bounded channel backpressure and clean cancel cleanup.';
const LANE_B_TEXT =
  'Pairs sliding-window rate limits with 15s SSE keep-alive pings and structured line-by-line diff synthesis.';

type SectionKey = 'route' | 'compare' | 'canvas' | 'studio' | 'control';

export function ShowcaseNarrative() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState<Record<SectionKey, boolean>>({
    route: false,
    compare: false,
    canvas: false,
    studio: false,
    control: false,
  });
  const [reducedMotion, setReducedMotion] = useState(false);
  const [phaseStep, setPhaseStep] = useState(3);

  useEffect(() => {
    const isReduced =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.dataset.reducedMotion === 'true');
    const initId = window.setTimeout(() => {
      setReducedMotion(isReduced);
      if (isReduced) setPhaseStep(3);
    }, 0);

    if (typeof IntersectionObserver !== 'function') {
      return () => window.clearTimeout(initId);
    }

    const observer = new IntersectionObserver(
      (entries) => {
        setInView((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const entry of entries) {
            const key = entry.target.getAttribute(
              'data-weave-anchor'
            ) as SectionKey | null;
            if (key && key in next && next[key] !== entry.isIntersecting) {
              next[key] = entry.isIntersecting;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      { threshold: 0.2 }
    );

    const anchors = containerRef.current?.querySelectorAll('[data-weave-anchor]');
    anchors?.forEach((node) => observer.observe(node));

    return () => {
      window.clearTimeout(initId);
      observer.disconnect();
    };
  }, []);

  const anyVisible = Object.values(inView).some(Boolean);

  useEffect(() => {
    if (reducedMotion || !anyVisible) return;
    // Bounded 3.0s cycle (4 steps × 750ms) paused automatically when offscreen
    const interval = window.setInterval(() => {
      setPhaseStep((s) => (s + 1) % 4);
    }, 750);
    return () => window.clearInterval(interval);
  }, [anyVisible, reducedMotion]);

  const routePolicyIdx = !reducedMotion && inView.route ? phaseStep : 0;
  const compareProgress =
    !reducedMotion && inView.compare ? (phaseStep + 1) / 4 : 1;
  const canvasVersionIdx =
    !reducedMotion && inView.canvas ? Math.min(2, phaseStep) : 2;
  const studioActiveStep = !reducedMotion && inView.studio ? phaseStep : 3;
  const controlEncrypted = reducedMotion || !inView.control || phaseStep >= 1;

  return (
    <div
      ref={containerRef}
      className="relative z-10 mx-auto w-full max-w-[1160px] px-4 sm:px-6 lg:px-8"
    >
      {/* 02 · ROUTE (Text Left, Card Right) */}
      <section
        id="route"
        aria-labelledby="section-route-heading"
        className="scroll-mt-20 border-t border-[var(--border-hairline)] py-12 lg:py-[88px]"
      >
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
          <div data-readable="true" className="loom-scroll-reveal">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-[var(--accent-primary)]"
              />
              <span>02 · ROUTE</span>
            </div>
            <h2
              id="section-route-heading"
              className="mt-3 max-w-[18ch] text-balance text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              One prompt. Right model.
            </h2>
            <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Looma&apos;s orchestrator classifies intent with a 2.5s timeout
              and heuristic fallback, applying your Balanced, Fastest, Cheapest,
              or Privacy-First policy with automatic pre-first-token failover.
            </p>
          </div>

          <div
            data-weave-anchor="route"
            className="loom-scroll-reveal rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-secondary)]">
                <Route className="size-3.5 text-[var(--accent-primary)]" />
                <span>Orchestrator Policy &amp; Failover</span>
              </div>
              <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Illustrative Preview
              </span>
            </div>

            <div className="mt-3.5 flex flex-wrap gap-1.5">
              {ROUTING_POLICIES.map((label, idx) => (
                <span
                  key={label}
                  className={
                    idx === routePolicyIdx
                      ? 'rounded-md border border-[var(--accent-primary)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] font-semibold text-[var(--text-primary)] transition-colors'
                      : 'rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-muted)] transition-colors'
                  }
                >
                  {label}
                </span>
              ))}
            </div>

            <div className="mt-4 space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-muted)]">
                <span>CLASSIFIER</span>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  gemini-3.5-flash-lite · 2.5s cap
                </span>
              </div>

              {/* Arrows attached to the chip that follows them + stacked cleanly below 480px */}
              <div className="flex flex-col items-start gap-1.5 border-t border-[var(--border-hairline)] pt-2 text-[var(--text-primary)] min-[480px]:flex-row min-[480px]:flex-wrap min-[480px]:items-center">
                <span className="whitespace-nowrap rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold">
                  gemini-4-hydrogen
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span aria-hidden="true" className="text-[var(--text-muted)]">
                    →
                  </span>
                  <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]">
                    openai/gpt-oss-120b
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span aria-hidden="true" className="text-[var(--text-muted)]">
                    →
                  </span>
                  <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[var(--text-secondary)]">
                    gemini-3.5-flash
                  </span>
                </span>
              </div>
              <div className="text-[10px] text-[var(--text-muted)]">
                Auto-failover on HTTP 429, 402, 5xx, or 12s pre-first-token timeout.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 03 · COMPARE (Text First on Mobile, Card Left / Text Right on Desktop) */}
      <section
        id="compare"
        aria-labelledby="section-compare-heading"
        className="scroll-mt-20 border-t border-[var(--border-hairline)] py-12 lg:py-[88px]"
      >
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
          <div data-readable="true" className="loom-scroll-reveal lg:order-2">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-[var(--accent-primary)]"
              />
              <span>03 · COMPARE</span>
            </div>
            <h2
              id="section-compare-heading"
              className="mt-3 max-w-[20ch] text-balance text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              Side-by-side truth, minus the bias.
            </h2>
            <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Stream up to four models in parallel inside Split Arena, mask
              identities for Blind A/B/C/D voting, inspect line-by-line diffs,
              and score outputs with an AI Judge.
            </p>
          </div>

          <div
            data-weave-anchor="compare"
            className="loom-scroll-reveal rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:order-1"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-secondary)]">
                <Columns2 className="size-3.5 text-[var(--accent-primary)]" />
                <span>Split Arena · Up to 4 Lanes</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  <EyeOff className="size-3 text-[var(--accent-primary)]" />
                  Blind Mode
                </span>
                <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                  <Scale className="size-3 text-[var(--accent-primary)]" />
                  AI Judge
                </span>
              </div>
            </div>

            <div className="mt-3.5 grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center justify-between font-mono text-[10.5px]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Model A · Masked
                  </span>
                  <span className="text-[var(--text-muted)]">Lane 1</span>
                </div>
                <p className="sr-only">{LANE_A_TEXT}</p>
                <p
                  aria-live="off"
                  aria-hidden="true"
                  className="mt-2 min-h-[54px] text-xs leading-relaxed text-[var(--text-secondary)]"
                >
                  {LANE_A_TEXT.slice(
                    0,
                    Math.max(18, Math.round(LANE_A_TEXT.length * compareProgress))
                  )}
                </p>
              </div>

              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center justify-between font-mono text-[10.5px]">
                  <span className="font-semibold text-[var(--text-primary)]">
                    Model B · Masked
                  </span>
                  <span className="text-[var(--text-muted)]">Lane 2</span>
                </div>
                <p className="sr-only">{LANE_B_TEXT}</p>
                <p
                  aria-live="off"
                  aria-hidden="true"
                  className="mt-2 min-h-[54px] text-xs leading-relaxed text-[var(--text-secondary)]"
                >
                  {LANE_B_TEXT.slice(
                    0,
                    Math.max(18, Math.round(LANE_B_TEXT.length * compareProgress))
                  )}
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <span>Illustrative Split Arena preview</span>
              <span>Blind reveal · Diff · Consensus</span>
            </div>
          </div>
        </div>
      </section>

      {/* 04 · CANVAS (Text Left, Card Right) */}
      <section
        id="canvas"
        aria-labelledby="section-canvas-heading"
        className="scroll-mt-20 border-t border-[var(--border-hairline)] py-12 lg:py-[88px]"
      >
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
          <div data-readable="true" className="loom-scroll-reveal">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-[var(--accent-primary)]"
              />
              <span>04 · CANVAS</span>
            </div>
            <h2
              id="section-canvas-heading"
              className="mt-3 max-w-[18ch] text-balance text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              Shape live artifacts in isolation.
            </h2>
            <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Open the Living Canvas drawer alongside any thread to preview
              HTML, code, and Mermaid diagrams inside a sandboxed CSP iframe
              with versioned snapshots, export, and share links.
            </p>
          </div>

          <div
            data-weave-anchor="canvas"
            className="loom-scroll-reveal rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-secondary)]">
                <PanelRight className="size-3.5 text-[var(--accent-primary)]" />
                <span>Living Canvas Drawer</span>
              </div>
              <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                <Lock className="size-3 text-[var(--status-live)]" />
                Sandboxed CSP isolation
              </span>
            </div>

            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
              <div className="flex items-center gap-1.5">
                <GitBranch className="size-3.5 text-[var(--text-muted)]" />
                {(['v1', 'v2', 'v3'] as const).map((ver, idx) => {
                  const isActive = idx === canvasVersionIdx;
                  return (
                    <span
                      key={ver}
                      className={
                        isActive
                          ? 'rounded border border-[var(--accent-primary)] bg-[var(--bg-subtle)] px-2 py-0.5 font-semibold text-[var(--text-primary)] transition-colors'
                          : 'rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[var(--text-muted)] transition-colors'
                      }
                    >
                      {isActive ? `${ver} · Active` : ver}
                    </span>
                  );
                })}
              </div>
              <span className="text-[var(--text-muted)]">
                telemetry-card.html
              </span>
            </div>

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
                <div>&lt;section class=&quot;card&quot;&gt;</div>
                <div className="pl-3 text-[var(--text-muted)]">
                  &lt;header&gt;Usage Ledger&lt;/header&gt;
                </div>
                <div className="pl-3 text-[var(--text-muted)]">
                  &lt;dl class=&quot;tabular-nums&quot;&gt;…&lt;/dl&gt;
                </div>
                <div>&lt;/section&gt;</div>
              </div>
              <div className="flex flex-col justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                    Sandboxed Preview
                  </span>
                  <LoomaMark className="size-3.5 text-[var(--text-primary)]" />
                </div>
                <div className="mt-2 space-y-1.5">
                  <div className="h-2 w-3/4 rounded-sm bg-[var(--bg-subtle)]" />
                  <div className="h-2 w-1/2 rounded-sm bg-[var(--accent-primary)]/45" />
                </div>
                <div className="mt-3 font-mono text-[10px] text-[var(--text-muted)]">
                  Versioned · Exportable · Shareable
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 05 · STUDIO (Text First on Mobile, Card Left / Text Right on Desktop) */}
      <section
        id="studio"
        aria-labelledby="section-studio-heading"
        className="scroll-mt-20 border-t border-[var(--border-hairline)] py-12 lg:py-[88px]"
      >
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
          <div data-readable="true" className="loom-scroll-reveal lg:order-2">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-[var(--accent-primary)]"
              />
              <span>05 · STUDIO</span>
            </div>
            <h2
              id="section-studio-heading"
              className="mt-3 max-w-[20ch] text-balance text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              Async media generation, wired to chat.
            </h2>
            <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Queue Text-to-Image and Image-to-Video jobs through Kling AI
              Studio with idempotent submissions, reusable settings, favorites,
              and one-click handoff back into Chat or Canvas.
            </p>
          </div>

          <div
            data-weave-anchor="studio"
            className="loom-scroll-reveal rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:order-1"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-secondary)]">
                <Video className="size-3.5 text-[var(--accent-primary)]" />
                <span>Kling AI Media Studio</span>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[10px]">
                <span className="rounded border border-[var(--accent-primary)] bg-[var(--bg-subtle)] px-2 py-0.5 font-semibold text-[var(--text-primary)]">
                  Text to Image
                </span>
                <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[var(--text-muted)]">
                  Image to Video
                </span>
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { frame: 'FRAME 01', readyAt: 0 },
                { frame: 'FRAME 02', readyAt: 1 },
                { frame: 'FRAME 03', readyAt: 2 },
              ].map((item, idx) => {
                const isReady = studioActiveStep >= item.readyAt;
                const isHighlight = idx === 0;
                return (
                  <div
                    key={item.frame}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 font-mono text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[var(--text-muted)]">
                      <span className="whitespace-nowrap">{item.frame}</span>
                      <span
                        className={
                          isReady && isHighlight
                            ? 'whitespace-nowrap text-[var(--status-live)]'
                            : 'whitespace-nowrap text-[var(--text-muted)]'
                        }
                      >
                        {isReady ? 'Ready' : 'Queued'}
                      </span>
                    </div>
                    <StudioStoryboardThumb
                      variant={idx as 0 | 1 | 2}
                      className="h-14 w-full"
                    />
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                      <div
                        className={
                          isHighlight
                            ? 'h-full w-full bg-[var(--accent-primary)] transition-all'
                            : isReady
                              ? 'h-full w-full bg-[var(--border-strong)] transition-all'
                              : 'h-full w-1/3 bg-[var(--accent-primary)]/60 transition-all'
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-muted)]">
              <span>Illustrative Studio queue · kling-v1.6</span>
              <span>Reuse · Send to Chat · Open in Canvas</span>
            </div>
          </div>
        </div>
      </section>

      {/* 06 · CONTROL (Text Left, Card Right) */}
      <section
        id="control"
        aria-labelledby="section-control-heading"
        className="scroll-mt-20 border-t border-[var(--border-hairline)] py-12 lg:py-[88px]"
      >
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
          <div data-readable="true" className="loom-scroll-reveal">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.14em] uppercase text-[var(--text-muted)]">
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-[var(--accent-primary)]"
              />
              <span>06 · CONTROL</span>
            </div>
            <h2
              id="section-control-heading"
              className="mt-3 max-w-[18ch] text-balance text-3xl font-semibold tracking-[-0.03em] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              Your keys.
              <br className="hidden lg:inline" /> Your budget.
              <br className="hidden lg:inline" /> Your history.
            </h2>
            <p className="mt-3.5 text-sm leading-relaxed text-[var(--text-secondary)] sm:text-[15px]">
              Encrypt BYOK provider keys server-side with AES-256-GCM, enforce
              daily and monthly USD spend caps, enable zero-history Privacy
              Mode, and inspect per-token and cached usage under strict RLS.
            </p>
          </div>

          <div
            data-weave-anchor="control"
            className="loom-scroll-reveal rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-secondary)]">
                <KeyRound className="size-3.5 text-[var(--accent-primary)]" />
                <span>BYOK Vault &amp; Spend Guard</span>
              </div>
              <span className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                <ShieldCheck className="size-3 text-[var(--status-live)]" />
                {controlEncrypted
                  ? 'Server-side encrypted'
                  : 'Encrypting key…'}
              </span>
            </div>

            <div className="mt-3.5 space-y-2 font-mono text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
                <span className="text-[var(--text-primary)]">
                  Provider Vault
                </span>
                <span className="text-[var(--text-muted)]">
                  Masked keyHint · Test Key
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
                <span className="text-[var(--text-primary)]">
                  Spend Limits
                </span>
                <span className="tabular-nums text-[var(--text-muted)]">
                  Daily &amp; monthly USD caps
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2">
                <span className="flex items-center gap-1.5 text-[var(--text-primary)]">
                  <Layers className="size-3.5 text-[var(--accent-primary)]" />
                  <span>Privacy Mode &amp; Telemetry</span>
                </span>
                <span className="text-[var(--text-muted)]">
                  Zero-history toggle · RLS
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
