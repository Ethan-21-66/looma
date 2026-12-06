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
import { cn } from '@/lib/utils';

const COMPARE_STREAM_MS = 3400;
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
  const sectionRef = useRef<HTMLElement | null>(null);
  const [hasEntered, setHasEntered] = useState(false);
  const [progress, setProgress] = useState(1);
  const [runId, setRunId] = useState(0);

  const [blindMode, setBlindMode] = useState(true);
  const [revealed, setRevealed] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [showJudge, setShowJudge] = useState(true);
  const [vote, setVote] = useState<'A' | 'B' | null>(null);
  const [counterProgress, setCounterProgress] = useState(1);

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
        setCounterProgress(1);
        return true;
      }
      const visiblePx = Math.min(rect.bottom, vh) - Math.max(rect.top, 0);
      if (rect.height > 0 && visiblePx / rect.height >= 0.55) {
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
      { threshold: 0.55 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!hasEntered) return;
    if (isStaticMotionPreferred()) {
      const id = window.setTimeout(() => {
        setProgress(1);
        setCounterProgress(1);
      }, 0);
      return () => window.clearTimeout(id);
    }

    let cancelled = false;
    const start = performance.now();
    const initId = window.setTimeout(() => {
      if (!cancelled) {
        setProgress(0);
        setCounterProgress(0);
      }
    }, 0);

    let unsub: (() => void) | null = null;
    unsub = subscribeRaf((now) => {
      if (cancelled) return;
      const elapsed = now - start;
      const next = Math.min(1, elapsed / COMPARE_STREAM_MS);
      const countRatio = Math.min(1, elapsed / 720);
      const countEased = 1 - Math.pow(1 - countRatio, 3);
      setProgress(next);
      setCounterProgress(countEased);
      if (next >= 1 && countRatio >= 1) {
        unsub?.();
        unsub = null;
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(initId);
      unsub?.();
    };
  }, [hasEntered, runId]);

  // Distinct realistic token rates: Lane A (94 tok/s) finishes faster than Lane B (68 tok/s)
  const laneARatio = Math.min(1, progress * 1.24);
  const laneBRatio = Math.min(1, Math.max(0, (progress - 0.06) * 1.06));

  const laneAVisible = useMemo(() => {
    const total = countSegmentsChars(LANE_A_SEGMENTS);
    return sliceStreamSegments(
      LANE_A_SEGMENTS,
      Math.max(1, Math.round(total * laneARatio))
    );
  }, [laneARatio]);

  const laneBVisible = useMemo(() => {
    const total = countSegmentsChars(LANE_B_SEGMENTS);
    return sliceStreamSegments(
      LANE_B_SEGMENTS,
      Math.max(1, Math.round(total * laneBRatio))
    );
  }, [laneBRatio]);

  const isMasked = blindMode && !revealed;
  const judgeScoresVisible = showJudge && (!blindMode || revealed);

  const handleToggleBlind = () => {
    setBlindMode((prev) => {
      const next = !prev;
      if (next) setRevealed(false);
      return next;
    });
  };

  const handleRevealToggle = () => {
    setRevealed((prev) => !prev);
  };

  const handleReplay = () => {
    setVote(null);
    setRevealed(false);
    setBlindMode(true);
    setRunId((r) => r + 1);
  };

  const compareCaption = !isMasked
    ? 'Unmasked · Compare model identities, token speed, and AI Judge scores side by side.'
    : vote
      ? `Vote recorded for Model ${vote} — click Reveal Models to unmask identities and inspect AI Judge scores.`
      : progress < 0.96
        ? 'Streaming two models in parallel at distinct speeds (94 tok/s vs 68 tok/s) with identities masked.'
        : 'Blind comparison ready · Read both answers without brand bias, vote A or B, then click Reveal Models.';

  return (
    <section
      ref={sectionRef}
      id="compare"
      data-deck-section="true"
      aria-labelledby="section-compare-heading"
      className="relative z-[12] scroll-mt-20 py-20 lg:min-h-[94vh] lg:py-28"
    >
      <div
        data-deck-stage="true"
        className="loom-deck-stage loom-deck-sticky"
      >
        <LoomDivider className="mb-10" />

        {/* Centered Editorial Header */}
        <div
          data-readable="true"
          className="mx-auto flex max-w-2xl flex-col items-center text-center"
        >
          <IndexLabelDecode text="03 · COMPARE" />
          <h2
            id="section-compare-heading"
            className="mt-3 max-w-[22ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
          >
            Compare models side by side without brand bias.
          </h2>
          <p className="mt-3.5 max-w-[62ch] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
            Stream up to four models in parallel inside Split Arena, mask
            identities for Blind A/B/C/D voting, wipe in line-by-line diffs, and
            score answers with an AI Judge.
          </p>
        </div>

        {/* Full-Span Wide Split Arena */}
        <div
          data-weave-anchor="compare"
          data-rim-card="true"
          className="loom-card-rim mt-8 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6"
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
                  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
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
                onClick={() => setShowDiff((d) => !d)}
                aria-pressed={showDiff}
                data-testid="compare-toggle-diff"
                className={cn(
                  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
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
                onClick={() => setShowJudge((j) => !j)}
                aria-pressed={showJudge}
                data-testid="compare-toggle-judge"
                className={cn(
                  'inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border px-3 font-mono text-xs font-medium transition-colors sm:min-h-[36px]',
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
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[36px] sm:px-2.5"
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

          {/* Two Parallel Lanes */}
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {/* Lane A */}
            <div
              className={cn(
                'flex min-w-0 flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-4 transition-colors',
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
                      !isMasked && 'loom-clip-wipe'
                    )}
                  >
                    {isMasked ? 'Model A · Masked' : 'gemini-4-hydrogen'}
                  </span>
                  <span
                    data-testid="compare-toks-a"
                    className="tabular-nums text-[var(--text-secondary)]"
                  >
                    {(1.1 * Math.min(1, laneARatio)).toFixed(1)}s ·{' '}
                    {Math.round(94 * counterProgress)} tok/s
                  </span>
                </div>

                <p className="mt-3 min-h-[78px] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
                  <TokenizedSegments segments={laneAVisible} />
                </p>

                {showDiff && (
                  <div
                    data-testid="compare-diff-a"
                    className="loom-clip-wipe mt-3 rounded border-l-2 border-[var(--accent-primary)] bg-[var(--bg-subtle)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                  >
                    + {LANE_A_DIFF}
                  </div>
                )}
              </div>

              {/* AI Judge Score Bar A (animates in on reveal) */}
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
                      className="loom-clip-wipe h-full bg-[var(--accent-fill-strong)]"
                      style={{ width: '94%' }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Lane B */}
            <div
              className={cn(
                'flex min-w-0 flex-col justify-between rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-4 transition-colors',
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
                      !isMasked && 'loom-clip-wipe'
                    )}
                  >
                    {isMasked ? 'Model B · Masked' : 'openai/gpt-oss-120b'}
                  </span>
                  <span
                    data-testid="compare-toks-b"
                    className="tabular-nums text-[var(--text-secondary)]"
                  >
                    {(1.6 * Math.min(1, laneBRatio)).toFixed(1)}s ·{' '}
                    {Math.round(68 * counterProgress)} tok/s
                  </span>
                </div>

                <p className="mt-3 min-h-[78px] text-[15px] leading-[1.58] text-[var(--text-secondary)]">
                  <TokenizedSegments segments={laneBVisible} />
                </p>

                {showDiff && (
                  <div
                    data-testid="compare-diff-b"
                    className="loom-clip-wipe mt-3 rounded border-l-2 border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-1.5 font-mono text-xs text-[var(--text-primary)]"
                  >
                    + {LANE_B_DIFF}
                  </div>
                )}
              </div>

              {/* AI Judge Score Bar B (animates in on reveal) */}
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
                      className="loom-clip-wipe h-full bg-[var(--text-primary)]"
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
                onClick={() => setVote('A')}
                aria-pressed={vote === 'A'}
                data-testid="section-compare-vote-a"
                className={cn(
                  'loom-btn inline-flex min-h-[38px] items-center gap-1.5 border px-3.5 font-mono text-xs font-semibold',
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
                onClick={() => setVote('B')}
                aria-pressed={vote === 'B'}
                data-testid="section-compare-vote-b"
                className={cn(
                  'loom-btn inline-flex min-h-[38px] items-center gap-1.5 border px-3.5 font-mono text-xs font-semibold',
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
                className="loom-btn loom-btn-secondary inline-flex min-h-[38px] items-center gap-1.5 border border-[var(--accent-primary)] bg-[var(--bg-canvas)] px-3.5 font-mono text-xs font-semibold text-[var(--text-primary)]"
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
