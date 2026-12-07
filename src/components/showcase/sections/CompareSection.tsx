'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Columns2,
  Eye,
  EyeOff,
  GitCompareArrows,
  RotateCcw,
  Scale,
} from 'lucide-react';
import {
  IndexLabelDecode,
  LoomDivider,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import { TokenizedSegments } from '@/components/showcase/TokenizedStreamView';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import {
  countSegmentsChars,
  sliceStreamSegments,
  type StreamSegment,
} from '@/lib/showcase/stream-tokens';
import { useBidirectionalDeckDemo } from '@/lib/showcase/use-deck-demo';
import { cn } from '@/lib/utils';

const COMPARE_STREAM_MS = 2200;
const COMPARE_PROMPT =
  'Compare two ways to explain recursion to a beginner: one visual analogy, one minimal code example.';

const LANE_A_SEGMENTS: readonly StreamSegment[] = [
  { text: 'Picture opening a ', style: 'plain' },
  { text: 'nested wooden Matryoshka doll', style: 'bold' },
  {
    text: ' to find a smaller copy of the exact same shape inside. You repeat one rule until you reach the tiniest solid doll — the ',
    style: 'plain',
  },
  { text: 'base case', style: 'code' },
  {
    text: ' that stops the loop and lets every layer close back up cleanly.',
    style: 'plain',
  },
];

const LANE_B_SEGMENTS: readonly StreamSegment[] = [
  { text: 'Start with a tiny ', style: 'plain' },
  { text: 'countdown(n)', style: 'code' },
  { text: ' function: check ', style: 'plain' },
  { text: 'if (n === 0) return;', style: 'code' },
  { text: ' first, print ', style: 'plain' },
  { text: 'n', style: 'code' },
  { text: ', then call ', style: 'plain' },
  { text: 'countdown(n - 1)', style: 'code' },
  {
    text: '. Calling countdown(3) prints 3, 2, 1 and stops cleanly at zero.',
    style: 'plain',
  },
];

const LANE_A_DIFF = 'Visual mental model first · intuitive everyday object';
const LANE_B_DIFF = 'Concrete 3-line trace · shows stopping rule directly';

export function CompareSection() {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [userInteracted, setUserInteracted] = useState(false);
  const { isFocused, playKey, staticMode, triggerReplay } =
    useBidirectionalDeckDemo(cardRef, userInteracted);

  // Armed at frame 0 (never pre-finished before entering focus)
  const [progress, setProgress] = useState(0);
  const [counterProgress, setCounterProgress] = useState(0);
  const [manualRunId, setManualRunId] = useState(0);

  const [blindMode, setBlindMode] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [showJudge, setShowJudge] = useState(true);
  const [vote, setVote] = useState<'A' | 'B' | null>(null);

  useEffect(() => {
    if (!isFocused && !userInteracted) {
      const resetId = window.setTimeout(() => {
        setProgress(0);
        setCounterProgress(0);
      }, 0);
      return () => window.clearTimeout(resetId);
    }

    if (staticMode || isStaticMotionPreferred()) {
      const id = window.setTimeout(() => {
        setProgress(1);
        setCounterProgress(1);
      }, 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    let unsub: (() => void) | null = null;
    // Allow left (-34px) and right (+34px) lanes to lock at center before streaming begins
    const startDelay = manualRunId === 0 ? 320 : 0;
    const initId = window.setTimeout(() => {
      if (!cancelled) {
        setProgress(0);
        setCounterProgress(0);
      }
    }, 0);

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;
      const start = performance.now();
      unsub = subscribeRaf((now) => {
        if (cancelled) return;
        const elapsed = now - start;
        const next = Math.min(1, elapsed / COMPARE_STREAM_MS);
        const countRatio = Math.min(1, elapsed / 760);
        const countEased = 1 - Math.pow(1 - countRatio, 3);
        setProgress(next);
        setCounterProgress(countEased);
        if (next >= 1 && countRatio >= 1) {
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

  // Distinct realistic token rates & latencies: Lane A finishes cleanly at 1.1s · 94 tok/s, Lane B at 1.6s · 68 tok/s
  const laneARatio = Math.min(1, progress / 0.7);
  const laneBRatio = Math.min(1, Math.max(0, (progress - 0.08) / 0.88));
  const laneALatencyStr =
    progress <= 0 ? '0.0' : (0.3 + 0.8 * laneARatio).toFixed(1);
  const laneBLatencyStr =
    progress <= 0 ? '0.0' : (0.5 + 1.1 * laneBRatio).toFixed(1);
  const streamSettled = progress >= 0.96;

  const laneAVisible = useMemo(() => {
    if (laneARatio <= 0) return [];
    const total = countSegmentsChars(LANE_A_SEGMENTS);
    return sliceStreamSegments(
      LANE_A_SEGMENTS,
      Math.max(1, Math.round(total * laneARatio))
    );
  }, [laneARatio]);

  const laneBVisible = useMemo(() => {
    if (laneBRatio <= 0) return [];
    const total = countSegmentsChars(LANE_B_SEGMENTS);
    return sliceStreamSegments(
      LANE_B_SEGMENTS,
      Math.max(1, Math.round(total * laneBRatio))
    );
  }, [laneBRatio]);

  const isMasked = blindMode && !revealed;
  const judgeScoresVisible = showJudge && (!blindMode || revealed);

  const handleToggleBlind = () => {
    setUserInteracted(true);
    setBlindMode((prev) => {
      const next = !prev;
      if (next) setRevealed(false);
      return next;
    });
  };

  const handleRevealToggle = () => {
    setUserInteracted(true);
    setRevealed((prev) => !prev);
  };

  const handleReplay = () => {
    setVote(null);
    setRevealed(false);
    setBlindMode(true);
    setManualRunId((r) => r + 1);
    triggerReplay();
  };

  const compareCaption = !isMasked
    ? 'Unmasked · Compare model identities, token speed, and AI Judge scores side by side.'
    : vote
      ? `Vote recorded for Model ${vote} — click Reveal Models to unmask identities and inspect AI Judge scores.`
      : progress <= 0
        ? 'Split Arena armed · Two masked lanes ready to lock and stream in parallel.'
        : progress < 0.96
          ? 'Streaming two models in parallel at distinct speeds (94 tok/s vs 68 tok/s) with identities masked.'
          : 'Blind comparison ready · Read both answers without brand bias, vote A or B, then click Reveal Models.';

  return (
    <section
      id="compare"
      data-scroll-deck="true"
      data-scroll-deck-kind="feature"
      aria-labelledby="section-compare-heading"
      className="relative z-10 scroll-mt-20 py-14 lg:py-16"
    >
      <div
        data-deck-surface="true"
        data-demo-focused={isFocused || userInteracted ? 'true' : 'false'}
        className="loom-scroll-deck-surface"
      >
        <LoomDivider className="mb-8" />

        {/* Centered Editorial Header */}
        <div
          data-readable="true"
          className="mx-auto flex max-w-2xl flex-col items-center text-center"
        >
          <IndexLabelDecode text="03 · COMPARE" />
          <h2
            id="section-compare-heading"
            className="mt-2.5 max-w-[22ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
          >
            Compare models side by side without brand bias.
          </h2>
          <p className="mt-3 max-w-[54ch] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
            Run up to four models on the same prompt and judge answers before
            seeing names. Inspect speed, line diffs, and optional AI Judge
            scores together.
          </p>
        </div>

        {/* Full-Span Wide Split Arena */}
        <div
          ref={cardRef}
          data-weave-anchor="compare"
          data-rim-card="true"
          className="loom-card-rim loom-deck-card mt-6 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-5"
        >
          {/* Arena Header & Controls */}
          <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] pb-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2 font-mono text-xs text-[var(--text-secondary)]">
              <Columns2 className="size-4 shrink-0 text-[var(--accent-primary)]" />
              <span
                key={isMasked ? 'masked-hdr' : 'revealed-hdr'}
                data-testid="compare-section-header"
                className={cn(
                  'font-semibold text-[var(--text-primary)]',
                  !isMasked && 'loom-clip-wipe'
                )}
              >
                {isMasked
                  ? 'Blind Arena · 2 Masked Lanes (up to 4)'
                  : 'Split Arena · gemini-4-hydrogen × openai/gpt-oss-120b'}
              </span>
            </div>

            <div
              data-testid="compare-controls-row"
              className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
            >
              <button
                type="button"
                onClick={handleToggleBlind}
                aria-pressed={blindMode}
                data-testid="compare-toggle-blind"
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
                  blindMode
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                )}
              >
                <EyeOff className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                <span>Blind Mode</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setUserInteracted(true);
                  setShowDiff((d) => !d);
                }}
                aria-pressed={showDiff}
                data-testid="compare-toggle-diff"
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
                  showDiff
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                )}
              >
                <GitCompareArrows className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                <span>Diff</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setUserInteracted(true);
                  setShowJudge((j) => !j);
                }}
                aria-pressed={showJudge}
                data-testid="compare-toggle-judge"
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
                  showJudge
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                )}
              >
                <Scale className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                <span>AI Judge</span>
              </button>

              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay split arena stream"
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[36px] sm:px-2.5"
              >
                <RotateCcw className="size-3.5 shrink-0" />
                <span>Replay</span>
              </button>
            </div>
          </div>

          {/* Prompt Context Strip + Blind Comparison Explanation Caption */}
          <div
            data-testid="compare-section-prompt"
            className="mt-4 flex flex-col gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-3"
          >
            <span className="shrink-0 whitespace-nowrap font-mono text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
              YOU · PROMPT
            </span>
            <p className="text-[15px] leading-[1.45] text-[var(--text-primary)]">
              {COMPARE_PROMPT}
            </p>
          </div>

          <p
            data-testid="compare-caption"
            className="mt-2.5 font-mono text-xs text-[var(--text-secondary)]"
          >
            {compareCaption}
          </p>

          {/* Two Parallel Lanes (Opposing Split Converge: -34px left / +34px right -> center lock) */}
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {/* Lane A */}
            <div
              className={cn(
                'loom-split-left flex min-w-0 flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-4',
                vote === 'A'
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5 font-mono text-xs">
                  <span
                    key={isMasked ? 'a-masked' : 'a-revealed'}
                    title={isMasked ? 'Model A · Masked' : 'gemini-4-hydrogen'}
                    className={cn(
                      'truncate whitespace-nowrap font-semibold text-[var(--text-primary)]',
                      !isMasked && 'loom-clip-wipe [animation-duration:500ms]'
                    )}
                  >
                    {isMasked ? 'Model A · Masked' : 'gemini-4-hydrogen'}
                  </span>
                  <span
                    data-testid="compare-toks-a"
                    className="min-w-[116px] text-right tabular-nums text-[var(--text-secondary)]"
                  >
                    {laneALatencyStr}s ·{' '}
                    {Math.round(94 * counterProgress)} tok/s
                  </span>
                </div>

                <p className="mt-3 min-h-[116px] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
                  {laneAVisible.length > 0 ? (
                    <>
                      <TokenizedSegments segments={laneAVisible} />
                      {laneARatio > 0 && laneARatio < 1 && (
                        <span className="ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-[var(--border-strong)] opacity-0" />
                      )}
                    </>
                  ) : (
                    <span className="block pt-3 font-mono text-xs text-[var(--text-muted)]">
                      Ready · 94 tok/s lane armed
                    </span>
                  )}
                </p>

                <div
                  data-testid="compare-diff-a"
                  aria-hidden={!(showDiff || streamSettled)}
                  className={cn(
                    'mt-3 rounded border-l-2 px-3 py-1.5 font-mono text-xs transition-opacity duration-300',
                    showDiff || streamSettled
                      ? showDiff
                        ? 'loom-clip-wipe border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)] opacity-100'
                        : 'loom-clip-wipe border-[var(--accent-primary)]/60 bg-[var(--bg-subtle)]/65 text-[var(--text-secondary)] opacity-100'
                      : 'pointer-events-none border-transparent bg-transparent text-transparent opacity-0'
                  )}
                >
                  + {LANE_A_DIFF}
                </div>
              </div>

              {/* AI Judge Score Bar A (animates in on 500ms reveal) */}
              {judgeScoresVisible && (
                <div
                  data-testid="compare-judge-a"
                  className="mt-4 border-t border-[var(--border-hairline)] pt-3 font-mono text-xs"
                >
                  <div className="flex items-center justify-between text-[var(--text-secondary)]">
                    <span>AI Judge · Intuition &amp; Clarity</span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      9.4 / 10
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                    <div
                      className="loom-clip-wipe h-full bg-[var(--accent-fill-strong)] [animation-duration:500ms]"
                      style={{ width: '94%' }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Lane B */}
            <div
              className={cn(
                'loom-split-right flex min-w-0 flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-4',
                vote === 'B'
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5 font-mono text-xs">
                  <span
                    key={isMasked ? 'b-masked' : 'b-revealed'}
                    title={isMasked ? 'Model B · Masked' : 'openai/gpt-oss-120b'}
                    className={cn(
                      'truncate whitespace-nowrap font-semibold text-[var(--text-primary)]',
                      !isMasked && 'loom-clip-wipe [animation-duration:500ms]'
                    )}
                  >
                    {isMasked ? 'Model B · Masked' : 'openai/gpt-oss-120b'}
                  </span>
                  <span
                    data-testid="compare-toks-b"
                    className="min-w-[116px] text-right tabular-nums text-[var(--text-secondary)]"
                  >
                    {laneBLatencyStr}s ·{' '}
                    {Math.round(68 * counterProgress)} tok/s
                  </span>
                </div>

                <p className="mt-3 min-h-[116px] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
                  {laneBVisible.length > 0 ? (
                    <>
                      <TokenizedSegments segments={laneBVisible} />
                      {laneBRatio > 0 && laneBRatio < 1 && (
                        <span className="ml-0.5 inline-block h-3.5 w-1.5 align-middle bg-[var(--border-strong)] opacity-0" />
                      )}
                    </>
                  ) : (
                    <span className="block pt-3 font-mono text-xs text-[var(--text-muted)]">
                      Ready · 68 tok/s lane armed
                    </span>
                  )}
                </p>

                <div
                  data-testid="compare-diff-b"
                  aria-hidden={!(showDiff || streamSettled)}
                  className={cn(
                    'mt-3 rounded border-l-2 px-3 py-1.5 font-mono text-xs transition-opacity duration-300',
                    showDiff || streamSettled
                      ? showDiff
                        ? 'loom-clip-wipe border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)] opacity-100'
                        : 'loom-clip-wipe border-[var(--border-strong)]/70 bg-[var(--bg-subtle)]/65 text-[var(--text-secondary)] opacity-100'
                      : 'pointer-events-none border-transparent bg-transparent text-transparent opacity-0'
                  )}
                >
                  + {LANE_B_DIFF}
                </div>
              </div>

              {/* AI Judge Score Bar B (animates in on 500ms reveal) */}
              {judgeScoresVisible && (
                <div
                  data-testid="compare-judge-b"
                  className="mt-4 border-t border-[var(--border-hairline)] pt-3 font-mono text-xs"
                >
                  <div className="flex items-center justify-between text-[var(--text-secondary)]">
                    <span>AI Judge · Precision &amp; Brevity</span>
                    <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                      9.1 / 10
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                    <div
                      className="loom-clip-wipe h-full bg-[var(--text-primary)] [animation-duration:500ms]"
                      style={{ width: '91%' }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Vote + Reveal Action Row */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setUserInteracted(true);
                  setVote('A');
                }}
                aria-pressed={vote === 'A'}
                data-testid="section-compare-vote-a"
                className={cn(
                  'loom-btn inline-flex min-h-[44px] items-center gap-1.5 border px-3.5 font-mono text-xs font-semibold sm:min-h-[38px]',
                  vote === 'A'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                )}
              >
                {vote === 'A' && (
                  <Check className="size-3.5 text-[var(--accent-text)]" />
                )}
                <span>Vote A</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setUserInteracted(true);
                  setVote('B');
                }}
                aria-pressed={vote === 'B'}
                data-testid="section-compare-vote-b"
                className={cn(
                  'loom-btn inline-flex min-h-[44px] items-center gap-1.5 border px-3.5 font-mono text-xs font-semibold sm:min-h-[38px]',
                  vote === 'B'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                )}
              >
                {vote === 'B' && (
                  <Check className="size-3.5 text-[var(--accent-text)]" />
                )}
                <span>Vote B</span>
              </button>

              {vote && (
                <span
                  data-testid="compare-vote-confirmation"
                  className="font-mono text-xs font-medium text-[var(--status-live)]"
                >
                  Vote recorded for Lane {vote}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleRevealToggle}
                data-testid="section-compare-reveal"
                className="loom-btn loom-btn-secondary inline-flex min-h-[44px] items-center gap-1.5 border border-[var(--accent-primary)] bg-[var(--bg-canvas)] px-3.5 font-mono text-xs font-semibold text-[var(--text-primary)] sm:min-h-[38px]"
              >
                {isMasked ? (
                  <>
                    <Eye className="size-3.5 text-[var(--accent-text)]" />
                    <span>Reveal Models</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="size-3.5 text-[var(--accent-text)]" />
                    <span>Mask Identities</span>
                  </>
                )}
              </button>

              <span className="font-mono text-xs text-[var(--text-muted)]">
                Simulated demo — no network, no keys
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
