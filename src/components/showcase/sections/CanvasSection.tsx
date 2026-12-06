'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  GitBranch,
  Lock,
  PanelRight,
  RotateCcw,
} from 'lucide-react';
import { LoomaMark } from '@/components/shell/LoomaMark';
import {
  IndexLabelDecode,
  LoomDivider,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import { cn } from '@/lib/utils';

type CodeTokenKind = 'tag' | 'attr' | 'ink';

interface CodeLine {
  indent: number;
  tokens: Array<{ text: string; kind: CodeTokenKind }>;
}

interface CanvasSnapshot {
  id: 'v1' | 'v2' | 'v3';
  filename: string;
  inputTokens: number;
  cachedTokens: number;
  summary: string;
  statusTag: string;
  lines: CodeLine[];
  rawText: string;
}

const CANVAS_SNAPSHOTS: readonly CanvasSnapshot[] = [
  {
    id: 'v1',
    filename: 'telemetry-v1.html',
    inputTokens: 640,
    cachedTokens: 0,
    summary: 'Initial draft · base token counter',
    statusTag: 'DRAFT',
    lines: [
      {
        indent: 0,
        tokens: [
          { text: '<section ', kind: 'tag' },
          { text: 'class="looma-card"', kind: 'attr' },
          { text: '>', kind: 'tag' },
        ],
      },
      {
        indent: 2,
        tokens: [
          { text: '<header>', kind: 'tag' },
          { text: 'Usage Ledger', kind: 'ink' },
          { text: '</header>', kind: 'tag' },
        ],
      },
      {
        indent: 2,
        tokens: [
          { text: '<p ', kind: 'tag' },
          { text: 'class="mono"', kind: 'attr' },
          { text: '>', kind: 'tag' },
          { text: '640 tok', kind: 'ink' },
          { text: '</p>', kind: 'tag' },
        ],
      },
      { indent: 0, tokens: [{ text: '</section>', kind: 'tag' }] },
    ],
    rawText: `<section class="looma-card">\n  <header>Usage Ledger</header>\n  <p class="mono">640 tok</p>\n</section>`,
  },
  {
    id: 'v2',
    filename: 'telemetry-v2.html',
    inputTokens: 1040,
    cachedTokens: 480,
    summary: 'Added cached-token row + tabular alignment',
    statusTag: 'CACHED',
    lines: [
      {
        indent: 0,
        tokens: [
          { text: '<section ', kind: 'tag' },
          { text: 'class="looma-card"', kind: 'attr' },
          { text: '>', kind: 'tag' },
        ],
      },
      {
        indent: 2,
        tokens: [
          { text: '<header>', kind: 'tag' },
          { text: 'Usage Ledger · Cached', kind: 'ink' },
          { text: '</header>', kind: 'tag' },
        ],
      },
      {
        indent: 2,
        tokens: [
          { text: '<dl ', kind: 'tag' },
          { text: 'class="tabular-nums"', kind: 'attr' },
          { text: '>', kind: 'tag' },
        ],
      },
      {
        indent: 4,
        tokens: [
          { text: '<dd>', kind: 'tag' },
          { text: '1,040 in · 480 cached', kind: 'ink' },
          { text: '</dd>', kind: 'tag' },
        ],
      },
      { indent: 2, tokens: [{ text: '</dl>', kind: 'tag' }] },
      { indent: 0, tokens: [{ text: '</section>', kind: 'tag' }] },
    ],
    rawText: `<section class="looma-card">\n  <header>Usage Ledger · Cached</header>\n  <dl class="tabular-nums">\n    <dd>1,040 in · 480 cached</dd>\n  </dl>\n</section>`,
  },
  {
    id: 'v3',
    filename: 'telemetry-card.html',
    inputTokens: 1240,
    cachedTokens: 820,
    summary: 'Sealed CSP card · export & share ready',
    statusTag: 'ACTIVE',
    lines: [
      {
        indent: 0,
        tokens: [
          { text: '<section ', kind: 'tag' },
          { text: 'class="looma-card"', kind: 'attr' },
          { text: '>', kind: 'tag' },
        ],
      },
      {
        indent: 2,
        tokens: [
          { text: '<header ', kind: 'tag' },
          { text: 'data-vault="aes-256"', kind: 'attr' },
          { text: '>', kind: 'tag' },
        ],
      },
      {
        indent: 4,
        tokens: [
          { text: 'Usage Ledger', kind: 'ink' },
        ],
      },
      {
        indent: 2,
        tokens: [{ text: '</header>', kind: 'tag' }],
      },
      {
        indent: 2,
        tokens: [
          { text: '<dl ', kind: 'tag' },
          { text: 'class="tabular-nums"', kind: 'attr' },
          { text: '>', kind: 'tag' },
        ],
      },
      {
        indent: 4,
        tokens: [
          { text: '<dd>', kind: 'tag' },
          { text: '1,240 in · 820 cache', kind: 'ink' },
          { text: '</dd>', kind: 'tag' },
        ],
      },
      { indent: 2, tokens: [{ text: '</dl>', kind: 'tag' }] },
      { indent: 0, tokens: [{ text: '</section>', kind: 'tag' }] },
    ],
    rawText: `<section class="looma-card">\n  <header data-vault="aes-256">\n    Usage Ledger\n  </header>\n  <dl class="tabular-nums">\n    <dd>1,240 in · 820 cache</dd>\n  </dl>\n</section>`,
  },
] as const;

export function CanvasSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [versionIdx, setVersionIdx] = useState(2); // v3 default
  const [hasEntered, setHasEntered] = useState(false);
  const [streamProgress, setStreamProgress] = useState(1);
  const [runId, setRunId] = useState(0);
  const [fading, setFading] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const snapshot = CANVAS_SNAPSHOTS[versionIdx] ?? CANVAS_SNAPSHOTS[2];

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
    if (!hasEntered) return;
    if (isStaticMotionPreferred()) {
      const id = window.setTimeout(() => setStreamProgress(1), 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    const startDelay = runId === 0 && versionIdx === 2 ? 260 : 0;
    const initId = window.setTimeout(() => {
      if (!cancelled) setStreamProgress(0);
    }, 0);

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      const start = performance.now();
      unsub = subscribeRaf((now) => {
        if (cancelled) return;
        const next = Math.min(1, (now - start) / 1400);
        setStreamProgress(next);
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
  }, [hasEntered, versionIdx, runId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (fadeTimerRef.current !== null) window.clearTimeout(fadeTimerRef.current);
    };
  }, []);

  const selectVersion = (idx: number) => {
    if (idx === versionIdx) return;
    if (isStaticMotionPreferred()) {
      setVersionIdx(idx);
      return;
    }
    if (fadeTimerRef.current !== null) window.clearTimeout(fadeTimerRef.current);
    setFading(true);
    fadeTimerRef.current = window.setTimeout(() => {
      setVersionIdx(idx);
      setFading(false);
      fadeTimerRef.current = null;
    }, 125);
  };

  const handleCopy = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(snapshot.rawText).catch(() => {});
    }
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1200);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % CANVAS_SNAPSHOTS.length;
      selectVersion(next);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev =
        (idx - 1 + CANVAS_SNAPSHOTS.length) % CANVAS_SNAPSHOTS.length;
      selectVersion(prev);
      tabRefs.current[prev]?.focus();
    }
  };

  const visibleLineCount = Math.max(
    1,
    Math.ceil(snapshot.lines.length * streamProgress)
  );
  const syncedInput = Math.round(snapshot.inputTokens * streamProgress);
  const syncedCached = Math.round(snapshot.cachedTokens * streamProgress);
  const ledgerHeaderReady = streamProgress >= 0.25;
  const ledgerMetricsReady = streamProgress >= 0.52;
  const ledgerComplete = streamProgress >= 0.96;

  return (
    <section
      ref={sectionRef}
      id="canvas"
      data-deck-section="true"
      aria-labelledby="section-canvas-heading"
      className="relative z-10 scroll-mt-20 py-20 lg:py-28"
    >
      <div>
        <LoomDivider className="mb-10" />

        {/* Asymmetric 5 / 7 Split */}
        <div className="grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
          {/* Left 5 Columns: Tight Copy */}
          <div data-readable="true" className="min-w-0 lg:col-span-5">
            <IndexLabelDecode text="04 · CANVAS" />
            <h2
              id="section-canvas-heading"
              className="loom-line-mask mt-3 max-w-[18ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              <span className="loom-deck-headline">
                Build live artifacts inside a sealed sandbox.
              </span>
            </h2>
            <p className="loom-deck-body mt-3.5 max-w-[62ch] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
              Open the Living Canvas drawer alongside any thread to preview
              HTML, code, and Mermaid diagrams inside a sandboxed CSP iframe
              with versioned snapshots, one-click export, and share links.
            </p>
          </div>

          {/* Right 7 Columns: Living Canvas Code + Sandboxed Preview */}
          <div
            data-weave-anchor="canvas"
            data-rim-card="true"
            className="loom-card-rim loom-deck-card min-w-0 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5 lg:col-span-7"
          >
            {/* Top Toolbar: Version Tabs + Replay + Copy + CSP Sandbox Seal */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                  <PanelRight className="size-3.5 text-[var(--accent-primary)]" />
                  <span>Canvas</span>
                </span>

                <div
                  role="tablist"
                  aria-label="Canvas artifact versions"
                  className="inline-flex items-center gap-1"
                >
                  <GitBranch className="mr-0.5 size-3.5 text-[var(--text-muted)]" />
                  {CANVAS_SNAPSHOTS.map((ver, idx) => {
                    const selected = idx === versionIdx;
                    return (
                      <button
                        key={ver.id}
                        ref={(el) => {
                          tabRefs.current[idx] = el;
                        }}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => selectVersion(idx)}
                        onKeyDown={(e) => handleTabKeyDown(e, idx)}
                        data-testid={`canvas-version-${ver.id}`}
                        className={cn(
                          'inline-flex min-h-[32px] items-center rounded border px-2.5 font-mono text-xs font-medium transition-colors',
                          selected
                            ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                        )}
                      >
                        {ver.id}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRunId((r) => r + 1)}
                  aria-label="Replay canvas build animation"
                  data-testid="canvas-replay-btn"
                  className="inline-flex size-8 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  data-testid="canvas-copy-btn"
                  className="inline-flex min-h-[32px] items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  {copied ? (
                    <>
                      <Check className="size-3.5 text-[var(--status-live)]" />
                      <span className="text-[var(--status-live)]">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5 text-[var(--text-secondary)]" />
                      <span>Copy</span>
                    </>
                  )}
                </button>

                <span
                  key={ledgerComplete ? `csp-sealed-${runId}-${versionIdx}` : 'csp-mounting'}
                  data-testid="canvas-csp-badge"
                  className={cn(
                    'inline-flex min-h-[32px] items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-xs text-[var(--text-primary)]',
                    ledgerComplete && hasEntered && 'loom-once-pulse'
                  )}
                >
                  <Lock className="size-3.5 text-[var(--status-live)]" />
                  <span>CSP Sandbox</span>
                </span>
              </div>
            </div>

            {/* 250ms Cross-Fade Code + Progressive Live Usage Ledger Split */}
            <div
              className="mt-4 grid gap-3 transition-opacity duration-[250ms] sm:grid-cols-2"
              style={{ opacity: fading ? 0.15 : 1 }}
            >
              {/* Token-Only Syntax Tinted Code Pane (rises first; strict whitespace-nowrap per line) */}
              <div className="loom-canvas-code flex min-h-[208px] min-w-0 flex-col justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div className="min-w-0">
                  <div className="mb-2 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5 font-mono text-xs text-[var(--text-muted)]">
                    <span className="truncate">{snapshot.filename}</span>
                    <span className="shrink-0">{snapshot.id}</span>
                  </div>
                  <pre
                    tabIndex={0}
                    className="overflow-x-auto font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-primary)]"
                  >
                    <code>
                      {snapshot.lines
                        .slice(0, visibleLineCount)
                        .map((line, lineIdx) => (
                          <div
                            key={lineIdx}
                            style={{ paddingLeft: `${line.indent * 6}px` }}
                            className="whitespace-nowrap"
                          >
                            {line.tokens.map((tok, tokIdx) => (
                              <span
                                key={tokIdx}
                                className={
                                  tok.kind === 'tag'
                                    ? 'text-[var(--accent-text)]'
                                    : tok.kind === 'attr'
                                      ? 'text-[var(--text-muted)]'
                                      : 'text-[var(--text-primary)]'
                                }
                              >
                                {tok.text}
                              </span>
                            ))}
                            {lineIdx === visibleLineCount - 1 &&
                              streamProgress < 0.99 && (
                                <span
                                  aria-hidden="true"
                                  className="loom-caret ml-0.5 inline-block h-3.5 w-[2px] align-middle bg-[var(--accent-primary)]"
                                />
                              )}
                          </div>
                        ))}
                    </code>
                  </pre>
                </div>
              </div>

              {/* Live Sandboxed Preview (+140ms clip-path curtain wipe open + progressive tabular-nums counters) */}
              <div className="loom-canvas-sandbox flex min-h-[208px] min-w-0 flex-col justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
                <div
                  className={cn(
                    'flex items-center justify-between border-b border-[var(--border-hairline)] pb-2 transition-opacity duration-300',
                    ledgerHeaderReady ? 'opacity-100' : 'opacity-25'
                  )}
                >
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    Usage Ledger
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs text-[var(--accent-text)]">
                      {snapshot.statusTag}
                    </span>
                    <LoomaMark className="size-3.5 text-[var(--text-primary)]" />
                  </div>
                </div>

                <div
                  className={cn(
                    'my-3 grid grid-cols-3 gap-2 text-center font-mono transition-opacity duration-300',
                    ledgerMetricsReady ? 'opacity-100' : 'opacity-25'
                  )}
                >
                  <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-2">
                    <div className="text-xs text-[var(--text-muted)]">In</div>
                    <div
                      data-testid="canvas-preview-input"
                      className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]"
                    >
                      {syncedInput.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-2">
                    <div className="text-xs text-[var(--text-muted)]">
                      Cache
                    </div>
                    <div
                      data-testid="canvas-preview-cached"
                      className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]"
                    >
                      {syncedCached.toLocaleString()}
                    </div>
                  </div>
                  <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-2">
                    <div className="text-xs text-[var(--text-muted)]">USD</div>
                    <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--accent-text)]">
                      $0.00
                    </div>
                  </div>
                </div>

                <p
                  className={cn(
                    'text-[15px] leading-[1.45] text-[var(--text-secondary)] transition-opacity duration-300',
                    ledgerComplete ? 'opacity-100' : 'opacity-45'
                  )}
                >
                  {snapshot.summary}
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 font-mono text-xs text-[var(--text-muted)]">
              <span>Versioned snapshots · Export · Share links</span>
              <span>Simulated demo — no network, no keys</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
