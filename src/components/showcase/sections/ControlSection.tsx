'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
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
import { useBidirectionalDeckDemo } from '@/lib/showcase/use-deck-demo';
import { cn } from '@/lib/utils';

const SAMPLE_THREADS = [
  'Kyoto architectural walk',
  'Recursion visual vs. code',
  'Weekly Q2 status card v3',
] as const;

export function ControlSection() {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [userInteracted, setUserInteracted] = useState(false);
  const { isFocused, playKey, staticMode, triggerReplay } =
    useBidirectionalDeckDemo(cardRef, userInteracted);

  // Column 1: Vault key check (held veiled until focused -> Verifying key... -> ✓ Tested) + blur-to-clear reveal
  const [vaultPhase, setVaultPhase] = useState<
    'veiled' | 'verifying' | 'tested'
  >('veiled');
  const [keyRevealed, setKeyRevealed] = useState(false);
  const testTimerRef = useRef<number | null>(null);

  // Column 2: Spend caps held strictly at $0.00 until focused (>= 45% visible), then sweep up smoothly
  const [capProgress, setCapProgress] = useState(0);
  const [manualRunId, setManualRunId] = useState(0);
  const [capTooltipOpen, setCapTooltipOpen] = useState(false);

  // Column 3: Privacy Mode tactile switch clearing preview thread list with staggered fade
  const [privacyOn, setPrivacyOn] = useState(false);

  useEffect(() => {
    if (!isFocused && !userInteracted) {
      const resetId = window.setTimeout(() => {
        setCapProgress(0);
        setVaultPhase('veiled');
      }, 0);
      return () => window.clearTimeout(resetId);
    }

    if (staticMode || isStaticMotionPreferred()) {
      const id = window.setTimeout(() => {
        setCapProgress(1);
        setVaultPhase('tested');
      }, 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    const startDelay = manualRunId === 0 ? 160 : 0;

    const initId = window.setTimeout(() => {
      if (!cancelled) {
        setCapProgress(0);
        setVaultPhase('verifying');
      }
    }, 0);

    const vaultId = window.setTimeout(() => {
      if (!cancelled) setVaultPhase('tested');
    }, startDelay + 580);

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      const start = performance.now();
      unsub = subscribeRaf((now) => {
        if (cancelled) return;
        const ratio = Math.min(1, Math.max(0, (now - start) / 980));
        // Strict monotonic easeOutCubic in [0, 1] — never overshoots past $1.42 / $28.00
        const eased = 1 - Math.pow(1 - ratio, 3);
        setCapProgress((prev) => Math.min(1, Math.max(prev, eased)));
        if (ratio >= 1) {
          setCapProgress(1);
          unsub?.();
          unsub = null;
        }
      });
    }, startDelay);

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      window.clearTimeout(vaultId);
      window.clearTimeout(delayTimer);
      unsub?.();
    };
  }, [isFocused, manualRunId, playKey, staticMode, userInteracted]);

  useEffect(() => {
    return () => {
      if (testTimerRef.current !== null)
        window.clearTimeout(testTimerRef.current);
    };
  }, []);

  const handleTestKey = () => {
    setUserInteracted(true);
    if (testTimerRef.current !== null) window.clearTimeout(testTimerRef.current);
    if (staticMode || isStaticMotionPreferred()) {
      setVaultPhase('tested');
      return;
    }
    setVaultPhase('verifying');
    testTimerRef.current = window.setTimeout(() => {
      setVaultPhase('tested');
      testTimerRef.current = null;
    }, 480);
  };

  const handleReplay = () => {
    setManualRunId((r) => r + 1);
    triggerReplay();
  };

  const clampedCap = Math.min(1, Math.max(0, capProgress));
  const dailySpendNow = (1.42 * clampedCap).toFixed(2);
  const monthlySpendNow = (28.0 * clampedCap).toFixed(2);
  const dailyRatio = (1.42 / 10) * clampedCap;
  const monthlyRatio = (28.0 / 150) * clampedCap;

  const controlStatusCaption = privacyOn
    ? 'Zero-history active · prompts skip Postgres thread writes under strict RLS.'
    : vaultPhase === 'tested' && clampedCap >= 0.98
      ? 'AES-256-GCM key verified · $1.42 daily / $28.00 monthly caps armed (HTTP 429 guard).'
      : vaultPhase === 'verifying'
        ? 'Verifying server-side AES-256-GCM key & loading pre-stream USD spend caps…'
        : 'Per-token & cached usage · AES-256-GCM vault · Strict Postgres RLS';

  return (
    <section
      id="control"
      data-scroll-deck="true"
      data-scroll-deck-kind="feature"
      aria-labelledby="section-control-heading"
      className="relative z-10 scroll-mt-20 py-14 lg:py-16"
    >
      <div
        data-deck-surface="true"
        data-demo-focused={isFocused || userInteracted ? 'true' : 'false'}
        className="loom-scroll-deck-surface"
      >
        <LoomDivider className="mb-8" />

        {/* Split Header Above 3-Column Hairline Ledger */}
        <div className="grid items-end gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-12">
          <div data-readable="true">
            <IndexLabelDecode text="06 · CONTROL" />
            <h2
              id="section-control-heading"
              className="mt-2.5 max-w-[18ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              Your keys.
              <br className="hidden lg:inline" /> Your budget.
              <br className="hidden lg:inline" /> Your history.
            </h2>
          </div>

          <p
            data-readable="true"
            className="max-w-[54ch] text-[15px] leading-[1.58] text-[var(--text-secondary)] lg:justify-self-end"
          >
            Bring your own provider keys and set hard spending limits before a
            stream starts. Switch on Privacy Mode whenever a thread should
            leave no trace.
          </p>
        </div>

        {/* 3-Column Hairline Ledger (80ms column stagger + top-to-bottom vertical divider hairlines) */}
        <div
          ref={cardRef}
          data-weave-anchor="control"
          data-rim-card="true"
          className="loom-card-rim loom-deck-card mt-6 overflow-visible border border-[var(--border-strong)] bg-[var(--bg-surface)]"
        >
          <div className="relative grid divide-y divide-[var(--border-hairline)] lg:grid-cols-3 lg:divide-y-0">
            <span
              aria-hidden="true"
              className="loom-control-divider pointer-events-none absolute top-0 bottom-0 left-1/3 hidden w-px bg-[var(--border-hairline)] lg:block"
            />
            <span
              aria-hidden="true"
              className="loom-control-divider pointer-events-none absolute top-0 bottom-0 left-2/3 hidden w-px bg-[var(--border-hairline)] lg:block"
            />

            {/* Column 1: AES-256-GCM Vault */}
            <div
              style={{ ['--col-i' as string]: 0 }}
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
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                      <span
                        data-testid="control-masked-key"
                        className={cn(
                          'truncate font-semibold tabular-nums text-[var(--text-primary)] transition-opacity duration-300',
                          vaultPhase === 'veiled' && !keyRevealed
                            ? 'opacity-40'
                            : 'opacity-100'
                        )}
                      >
                        gsk_
                        <span
                          className={cn(
                            'inline-block transition-opacity duration-200',
                            keyRevealed
                              ? 'opacity-100'
                              : 'select-none opacity-65 blur-[2.5px]'
                          )}
                        >
                          {keyRevealed ? '7d8e91c2' : '••••••••'}
                        </span>
                        4a9f
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setUserInteracted(true);
                          setKeyRevealed((r) => !r);
                        }}
                        aria-pressed={keyRevealed}
                        aria-label={
                          keyRevealed
                            ? 'Mask key hint preview'
                            : 'Reveal sample key hint'
                        }
                        data-testid="control-reveal-key"
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        {keyRevealed ? (
                          <EyeOff className="size-3" />
                        ) : (
                          <Eye className="size-3" />
                        )}
                      </button>
                    </span>

                    <span
                      data-testid="control-key-status"
                      className={cn(
                        'inline-flex min-w-[104px] shrink-0 items-center justify-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 font-semibold',
                        vaultPhase === 'tested'
                          ? 'text-[var(--status-live)]'
                          : 'text-[var(--text-muted)]'
                      )}
                    >
                      {vaultPhase === 'tested' && <Check className="size-3" />}
                      <span>
                        {vaultPhase === 'verifying'
                          ? 'Verifying key…'
                          : vaultPhase === 'tested'
                            ? 'Tested'
                            : 'Armed'}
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
                  className="loom-btn loom-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-xs font-semibold text-[var(--text-primary)] sm:min-h-[36px]"
                >
                  <span>Test Key</span>
                </button>
              </div>
            </div>

            {/* Column 2: Daily & Monthly Spend Caps */}
            <div
              style={{ ['--col-i' as string]: 1 }}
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
                  data-testid="control-spend-caps-card"
                  className="mt-4 space-y-3 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
                >
                  <div>
                    <div className="flex items-center justify-between font-mono text-xs">
                      <span className="text-[var(--text-secondary)]">
                        Daily Cap
                      </span>
                      <span
                        data-testid="control-daily-spend"
                        data-raw-value={dailySpendNow}
                        className="min-w-[112px] text-right font-semibold tabular-nums text-[var(--text-primary)]"
                      >
                        ${dailySpendNow} / $10.00
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                      <div
                        data-testid="control-daily-bar"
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
                      <span
                        data-testid="control-monthly-spend"
                        data-raw-value={monthlySpendNow}
                        className="min-w-[120px] text-right font-semibold tabular-nums text-[var(--text-primary)]"
                      >
                        ${monthlySpendNow} / $150.00
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                      <div
                        data-testid="control-monthly-bar"
                        className="h-full w-full origin-left bg-[var(--text-primary)]"
                        style={{ transform: `scaleX(${monthlyRatio})` }}
                      />
                    </div>
                  </div>

                  {/* Folded cleanly INSIDE the Spend Caps card (no floating overlay or orphaned link) */}
                  <div className="border-t border-[var(--border-hairline)] pt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUserInteracted(true);
                        setCapTooltipOpen((o) => !o);
                      }}
                      aria-expanded={capTooltipOpen}
                      data-testid="control-inspect-429"
                      className="inline-flex min-h-[28px] items-center font-mono text-xs font-medium text-[var(--accent-text)] underline-offset-2 hover:underline"
                    >
                      {capTooltipOpen
                        ? 'Hide 429 quota guard'
                        : 'Inspect 429 quota guard'}
                    </button>
                    {capTooltipOpen && (
                      <div
                        role="note"
                        data-testid="control-cap-tooltip"
                        className="mt-2 rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-xs leading-snug text-[var(--text-primary)]"
                      >
                        Blocks over-cap requests pre-stream with HTTP 429
                        QUOTA_EXCEEDED.
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-4 font-mono text-xs text-[var(--text-muted)]">
                Per-token + cached token ledger
              </div>
            </div>

            {/* Column 3: Privacy Mode Tactile Toggle (high-contrast track & thumb in both Dark & Light) */}
            <div
              style={{ ['--col-i' as string]: 2 }}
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
                    onClick={() => {
                      setUserInteracted(true);
                      setPrivacyOn((p) => !p);
                    }}
                    className="inline-flex min-h-[44px] min-w-[48px] shrink-0 items-center justify-end"
                  >
                    <span
                      data-testid="control-privacy-track"
                      className={cn(
                        'relative inline-flex h-7 w-12 items-center rounded-full border transition-colors',
                        privacyOn
                          ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                          : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-block size-4 rounded-full transition-transform duration-200',
                          privacyOn
                            ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                            : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                        )}
                      />
                    </span>
                  </button>
                </div>

                <p className="mt-2.5 text-[15px] leading-[1.5] text-[var(--text-secondary)]">
                  Switch on zero-history mode to skip thread persistence
                  completely.
                </p>

                {/* Preview Thread List (staggered fade-out when Privacy Mode is ON) */}
                <div
                  data-testid="control-thread-list"
                  className="relative mt-4 min-h-[118px] overflow-hidden rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3"
                >
                  <ul
                    aria-hidden={privacyOn}
                    className={cn(
                      'space-y-1.5 font-mono text-xs text-[var(--text-secondary)]',
                      privacyOn && 'pointer-events-none'
                    )}
                  >
                    {SAMPLE_THREADS.map((title, idx) => (
                      <li
                        key={title}
                        style={{
                          ['--row-i' as string]: idx,
                          transitionDelay: privacyOn
                            ? `${idx * 45}ms`
                            : undefined,
                          opacity: privacyOn ? 0 : undefined,
                          transform: privacyOn
                            ? 'translate3d(0, -6px, 0)'
                            : undefined,
                        }}
                        className="loom-rls-row flex items-center justify-between rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[var(--text-primary)]"
                      >
                        <span className="truncate">{title}</span>
                        <span className="ml-2 shrink-0 text-[var(--text-muted)]">
                          RLS
                        </span>
                      </li>
                    ))}
                  </ul>

                  {privacyOn && (
                    <div
                      data-testid="control-privacy-confirmation"
                      className="loom-scene-enter absolute inset-0 flex flex-col items-center justify-center p-3 text-center font-mono text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-live)]">
                        <Check className="size-3.5" />
                        <span>Zero-history active</span>
                      </span>
                      <span className="mt-1 text-[var(--text-muted)]">
                        History cleared · prompts are not persisted.
                      </span>
                    </div>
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

          {/* Ledger Footer: Single live-updating 1-line status caption + Replay + honest simulated note */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-[inherit] border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-5 py-3 font-mono text-xs text-[var(--text-muted)]">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <span
                data-testid="control-status-caption"
                className="text-[var(--text-secondary)]"
              >
                {controlStatusCaption}
              </span>
              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay control spend caps and vault animation"
                data-testid="control-replay-btn"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[28px] sm:px-2"
              >
                <RotateCcw className="size-3" />
                <span>Replay</span>
              </button>
            </div>
            <span className="shrink-0">Simulated demo — no network, no keys</span>
          </div>
        </div>
      </div>
    </section>
  );
}
