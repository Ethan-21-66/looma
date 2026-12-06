'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  EyeOff,
  Gauge,
  KeyRound,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import {
  IndexLabelDecode,
  LoomDivider,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import { cn } from '@/lib/utils';

const SAMPLE_THREADS = [
  'Kyoto architectural walk',
  'Recursion visual vs. code',
  'Weekly Q2 status card v3',
] as const;

export function ControlSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [hasEntered, setHasEntered] = useState(false);

  // Column 1: Vault key reveal + interactive Test Key
  const [vaultPhase, setVaultPhase] = useState<'veiled' | 'testing' | 'tested'>(
    'tested'
  );
  const testTimerRef = useRef<number | null>(null);

  // Column 2: Spend caps fill on scroll into view + hover/focus tooltip
  const [capProgress, setCapProgress] = useState(1);
  const [runId, setRunId] = useState(0);
  const [capTooltipOpen, setCapTooltipOpen] = useState(false);

  // Column 3: Privacy Mode tactile switch clearing preview thread list
  const [privacyOn, setPrivacyOn] = useState(false);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver !== 'function') {
      const id = window.setTimeout(() => setHasEntered(true), 0);
      return () => window.clearTimeout(id);
    }

    const triggerIfReady = () => {
      const rect = el.getBoundingClientRect();
      const vh = Math.max(1, window.innerHeight);
      if (rect.bottom < vh * 0.15) {
        setHasEntered(true);
        setCapProgress(1);
        setVaultPhase('tested');
        return true;
      }
      const visiblePx = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);
      if (rect.height > 0 && visiblePx / rect.height >= 0.4) {
        setHasEntered(true);
        return true;
      }
      return false;
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting || triggerIfReady()) {
          setHasEntered(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Animate Spend Cap bars & Vault reveal once on first entry
  useEffect(() => {
    if (!hasEntered) return;
    if (isStaticMotionPreferred()) {
      const id = window.setTimeout(() => {
        setCapProgress(1);
        setVaultPhase('tested');
      }, 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    const start = performance.now();
    const initId = window.setTimeout(() => {
      if (!cancelled) {
        setCapProgress(0);
        setVaultPhase('veiled');
      }
    }, 0);

    const vaultId = window.setTimeout(() => {
      if (!cancelled) setVaultPhase('tested');
    }, 420);

    let unsub: (() => void) | null = null;
    unsub = subscribeRaf((now) => {
      if (cancelled) return;
      const ratio = Math.min(1, (now - start) / 760);
      const eased = 1 - Math.pow(1 - ratio, 3);
      setCapProgress(eased);
      if (ratio >= 1) {
        unsub?.();
        unsub = null;
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      window.clearTimeout(vaultId);
      unsub?.();
    };
  }, [hasEntered, runId]);

  useEffect(() => {
    return () => {
      if (testTimerRef.current !== null)
        window.clearTimeout(testTimerRef.current);
    };
  }, []);

  const handleTestKey = () => {
    if (testTimerRef.current !== null) window.clearTimeout(testTimerRef.current);
    if (isStaticMotionPreferred()) {
      setVaultPhase('tested');
      return;
    }
    setVaultPhase('testing');
    testTimerRef.current = window.setTimeout(() => {
      setVaultPhase('tested');
      testTimerRef.current = null;
    }, 480);
  };

  const dailySpendNow = (1.42 * capProgress).toFixed(2);
  const monthlySpendNow = (28.6 * capProgress).toFixed(2);
  const dailyRatio = Math.max(0.02, 0.142 * capProgress);
  const monthlyRatio = Math.max(0.02, 0.191 * capProgress);

  return (
    <>
      <LoomDivider />
      <section
        ref={sectionRef}
        id="control"
        data-choreo-section="true"
        aria-labelledby="section-control-heading"
        className="flex flex-col justify-center py-24 scroll-mt-20 lg:min-h-[78vh] lg:py-32"
      >
        {/* Split Header Above 3-Column Hairline Ledger */}
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-12">
          <div data-readable="true">
            <IndexLabelDecode text="06 · CONTROL" />
            <h2
              id="section-control-heading"
              className="loom-line-mask mt-3 max-w-[18ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              <span className="loom-choreo-headline">
                Your keys.
                <br className="hidden lg:inline" /> Your budget.
                <br className="hidden lg:inline" /> Your history.
              </span>
            </h2>
          </div>

          <p
            data-readable="true"
            className="loom-choreo-body max-w-[62ch] text-[15px] leading-[1.58] text-[var(--text-secondary)] lg:justify-self-end"
          >
            Encrypt BYOK provider keys server-side with AES-256-GCM, enforce
            daily and monthly USD spend caps before streaming, toggle
            zero-history Privacy Mode, and inspect per-token and cached usage
            under strict Postgres RLS.
          </p>
        </div>

        {/* 3-Column Hairline Ledger */}
        <div
          data-weave-anchor="control"
          data-rim-card="true"
          className="loom-card-rim loom-choreo-card mt-8 overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)]"
        >
          <div className="loom-parallax-inner">
            <div className="relative grid divide-y divide-[var(--border-hairline)] lg:grid-cols-3 lg:divide-y-0">
              {/* Drawing 1px vertical column hairlines on desktop */}
              <span
                aria-hidden="true"
                className="loom-control-hairline pointer-events-none absolute top-0 bottom-0 left-1/3 hidden w-px bg-[var(--border-hairline)] lg:block"
              />
              <span
                aria-hidden="true"
                className="loom-control-hairline pointer-events-none absolute top-0 bottom-0 left-2/3 hidden w-px bg-[var(--border-hairline)] lg:block"
              />
              {/* Column 1: AES-256-GCM Vault */}
              <div
                style={{ ['--choreo-i' as string]: 0 }}
                className="loom-control-col flex min-w-0 flex-col justify-between p-5"
              >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    <KeyRound className="size-3.5 text-[var(--accent-primary)]" />
                    <span>AES-256-GCM Vault</span>
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-[var(--status-live)]">
                    <ShieldCheck className="size-3.5" />
                    <span>Server-side encrypted</span>
                  </span>
                </div>

                <p className="mt-2.5 text-[15px] leading-[1.5] text-[var(--text-secondary)]">
                  Keys are sealed on the server and exposed to the browser only
                  as a masked hint.
                </p>

                <div className="mt-4 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
                  <div className="flex items-center justify-between gap-2 font-mono text-xs">
                    <span
                      data-testid="control-masked-key"
                      className={cn(
                        'font-semibold tabular-nums text-[var(--text-primary)] transition-opacity duration-300',
                        vaultPhase === 'veiled'
                          ? 'opacity-40'
                          : 'loom-clip-wipe opacity-100'
                      )}
                    >
                      gsk_••••••••4a9f
                    </span>
                    <span
                      data-testid="control-key-status"
                      className={cn(
                        'inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold',
                        vaultPhase === 'tested'
                          ? 'text-[var(--status-live)]'
                          : 'text-[var(--text-muted)]'
                      )}
                    >
                      {vaultPhase === 'tested' && <Check className="size-3" />}
                      <span>
                        {vaultPhase === 'testing' ? 'Testing…' : 'Tested'}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 font-mono text-xs text-[var(--text-muted)]">
                    Groq BYOK · Strict RLS scoped
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={handleTestKey}
                  data-testid="control-test-key"
                  className="loom-btn loom-btn-secondary inline-flex min-h-[36px] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-xs font-semibold text-[var(--text-primary)]"
                >
                  <span>Test Key</span>
                </button>
              </div>
            </div>

            {/* Column 2: Daily & Monthly Spend Caps */}
            <div
              style={{ ['--choreo-i' as string]: 1 }}
              className="loom-control-col flex min-w-0 flex-col justify-between p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    <Gauge className="size-3.5 text-[var(--accent-primary)]" />
                    <span>Spend Caps</span>
                  </span>
                  <span className="font-mono text-xs text-[var(--text-muted)]">
                    Pre-stream guard
                  </span>
                </div>

                <p className="mt-2.5 text-[15px] leading-[1.5] text-[var(--text-secondary)]">
                  Enforce hard daily and monthly USD limits before opening any
                  provider stream.
                </p>

                <div
                  className="relative mt-4 space-y-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
                  onMouseEnter={() => setCapTooltipOpen(true)}
                  onMouseLeave={() => setCapTooltipOpen(false)}
                >
                  <div>
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Daily Cap
                      </span>
                      <span
                        data-testid="control-daily-spend"
                        className="font-semibold tabular-nums text-[var(--text-primary)]"
                      >
                        ${dailySpendNow} / $10.00
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                      <div
                        className="h-full w-full origin-left bg-[var(--accent-fill-strong)]"
                        style={{ transform: `scaleX(${dailyRatio})` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Monthly Cap
                      </span>
                      <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                        ${monthlySpendNow} / $150.00
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                      <div
                        className="h-full w-full origin-left bg-[var(--text-primary)]"
                        style={{ transform: `scaleX(${monthlyRatio})` }}
                      />
                    </div>
                  </div>

                  {capTooltipOpen && (
                    <div
                      role="tooltip"
                      data-testid="control-cap-tooltip"
                      className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                    >
                      Blocks over-cap requests pre-stream with HTTP 429
                      QUOTA_EXCEEDED.
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => setCapTooltipOpen((o) => !o)}
                  onFocus={() => setCapTooltipOpen(true)}
                  onBlur={() => setCapTooltipOpen(false)}
                  className="font-mono text-xs text-[var(--accent-text)] underline-offset-2 hover:underline"
                >
                  Inspect 429 quota guard
                </button>
              </div>
            </div>

            {/* Column 3: Privacy Mode Tactile Toggle */}
            <div
              style={{ ['--choreo-i' as string]: 2 }}
              className="loom-control-col flex min-w-0 flex-col justify-between p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                    <EyeOff className="size-3.5 text-[var(--accent-primary)]" />
                    <span>Privacy Mode</span>
                  </span>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={privacyOn}
                    aria-label="Toggle zero-history Privacy Mode preview"
                    data-testid="control-privacy-toggle"
                    onClick={() => setPrivacyOn((p) => !p)}
                    className={cn(
                      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors',
                      privacyOn
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-fill-strong)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-subtle)]'
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-block size-4 rounded-full bg-[var(--bg-surface)] transition-transform duration-200',
                        privacyOn ? 'translate-x-[22px]' : 'translate-x-[3px]'
                      )}
                    />
                  </button>
                </div>

                <p className="mt-2.5 text-[15px] leading-[1.5] text-[var(--text-secondary)]">
                  Switch on zero-history mode to skip thread persistence
                  completely.
                </p>

                {/* Preview Thread List (staggered fade-out when Privacy Mode is ON) */}
                <div
                  data-testid="control-thread-list"
                  className="mt-4 min-h-[118px] rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
                >
                  {privacyOn ? (
                    <div
                      data-testid="control-privacy-confirmation"
                      className="flex h-full min-h-[92px] flex-col items-center justify-center text-center font-mono text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-live)]">
                        <Check className="size-3.5" />
                        <span>Zero-history active</span>
                      </span>
                      <span className="mt-1 text-[var(--text-muted)]">
                        History cleared · prompts are not persisted.
                      </span>
                    </div>
                  ) : (
                    <ul className="space-y-1.5 font-mono text-xs text-[var(--text-secondary)]">
                      {SAMPLE_THREADS.map((title, idx) => (
                        <li
                          key={title}
                          style={{
                            transitionDelay: `${idx * 48}ms`,
                          }}
                          className="flex items-center justify-between rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[var(--text-primary)] transition-all duration-200"
                        >
                          <span className="truncate">{title}</span>
                          <span className="ml-2 shrink-0 text-[var(--text-muted)]">
                            RLS
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="mt-4 font-mono text-xs text-[var(--text-muted)]">
                {privacyOn
                  ? 'Toggle off to restore sample threads'
                  : 'Toggle switch to test zero-history clear'}
              </div>
            </div>
          </div>

          {/* Ledger Footer with subtle Replay + ONE honest simulated note */}
          <div
            style={{ ['--choreo-i' as string]: 3 }}
            className="loom-choreo-item flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-5 py-3 font-mono text-xs text-[var(--text-muted)]"
          >
            <div className="flex items-center gap-2.5">
              <span>Per-token &amp; cached usage · Strict Postgres RLS</span>
              <button
                type="button"
                onClick={() => setRunId((r) => r + 1)}
                aria-label="Replay control spend caps and vault animation"
                data-testid="control-replay-btn"
                className="inline-flex size-7 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="size-3" />
              </button>
            </div>
            <span>Simulated demo — no network, no keys</span>
          </div>
          </div>
        </div>
      </section>
    </>
  );
}
