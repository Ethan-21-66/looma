'use client';

import { useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookmarkPlus,
  Check,
  ChevronDown,
  Columns2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDiff,
  Link2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Scale,
  Sparkles,
  Trash2,
  Trophy,
  Zap,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { computeLineDiff } from '@/lib/ai/diff';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { CitationRef, UnifiedMessage } from '@/types/ai';
import { CitationPills } from '../chat/CitationPills';
import { SynthesisCard } from './SynthesisCard';

interface SplitArenaViewProps {
  columns: UnifiedMessage[];
  synthesis?: UnifiedMessage | null;
  hasSynthesis?: boolean;
  citations?: CitationRef[];
  isStreaming?: boolean;
  isSynthesizing?: boolean;
  onSynthesize?: () => void;
  promptText?: string;
}

const BLIND_LABELS = ['Model A', 'Model B', 'Model C', 'Model D'];

function formatLatency(ms?: number): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return null;
  return ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${Math.round(ms)}ms`;
}

function escapeCsvCell(raw: string): string {
  const escaped = raw.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function SplitArenaView({
  columns,
  synthesis,
  hasSynthesis = false,
  citations = [],
  isStreaming = false,
  isSynthesizing = false,
  onSynthesize,
  promptText = '',
}: SplitArenaViewProps) {
  const scrollRefs = useRef<Array<HTMLDivElement | null>>([]);
  const isSyncingScrollRef = useRef(false);

  const [syncedScroll, setSyncedScroll] = useState(true);
  const [expandedColId, setExpandedColId] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [diffLeftIdx, setDiffLeftIdx] = useState(0);
  const [diffRightIdx, setDiffRightIdx] = useState(1);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [judgeCriteria, setJudgeCriteria] = useState('');
  const [voteNoteDraft, setVoteNoteDraft] = useState('');
  const [newLineupName, setNewLineupName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedErrorColId, setExpandedErrorColId] = useState<string | null>(
    null
  );
  const [mobileLayout, setMobileLayout] = useState<'stacked' | 'tabs'>('stacked');
  const [mobileTabIdx, setMobileTabIdx] = useState(0);

  const {
    customModels,
    liveFetchedModels,
    compareModels,
    savedCompareLineups,
    compareVotes,
    compareBlindByGroup,
    compareJudgeByGroup,
    applyCompareLineup,
    saveCompareLineup,
    deleteCompareLineup,
    toggleCompareBlind,
    voteCompareWinner,
    judgeCompareGroup,
    retryCompareColumn,
    continueWithCompareModel,
  } = useWorkspaceStore(
    useShallow((s) => ({
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      compareModels: s.compareModels,
      savedCompareLineups: s.savedCompareLineups,
      compareVotes: s.compareVotes,
      compareBlindByGroup: s.compareBlindByGroup,
      compareJudgeByGroup: s.compareJudgeByGroup,
      applyCompareLineup: s.applyCompareLineup,
      saveCompareLineup: s.saveCompareLineup,
      deleteCompareLineup: s.deleteCompareLineup,
      toggleCompareBlind: s.toggleCompareBlind,
      voteCompareWinner: s.voteCompareWinner,
      judgeCompareGroup: s.judgeCompareGroup,
      retryCompareColumn: s.retryCompareColumn,
      continueWithCompareModel: s.continueWithCompareModel,
    }))
  );

  const visibleCols = columns.slice(0, 4);
  const effectiveCitations = useMemo(() => {
    if (citations.length > 0) return citations;
    const seen = new Set<string>();
    const merged: CitationRef[] = [];
    for (const col of columns.slice(0, 4)) {
      for (const c of col.citations ?? []) {
        if (!seen.has(c.url)) {
          seen.add(c.url);
          merged.push(c);
        }
      }
    }
    return merged;
  }, [citations, columns]);
  const compareGroupId =
    visibleCols[0]?.compareGroupId ||
    `cmp-${visibleCols.map((c) => c.id).join('-')}`;
  const threadId = visibleCols[0]?.threadId || '';

  const currentVote = compareVotes?.[compareGroupId];
  const judgeResult = compareJudgeByGroup?.[compareGroupId];
  const isBlindRequested = Boolean(compareBlindByGroup?.[compareGroupId]);
  const isBlindActive = isBlindRequested && !currentVote;

  const readyToCompare = visibleCols.filter(
    (c) => c.content.trim().length > 0 && !c.isError
  ).length >= 2;

  const summaryStats = useMemo(() => {
    const valid = visibleCols.filter(
      (c) => !c.isError && c.content.trim().length > 0
    );
    if (valid.length === 0) return null;

    const withLatency = valid.filter(
      (c) => typeof c.compareLatencyMs === 'number' && c.compareLatencyMs > 0
    );
    const fastest =
      withLatency.length > 0
        ? [...withLatency].sort(
            (a, b) => (a.compareLatencyMs ?? 0) - (b.compareLatencyMs ?? 0)
          )[0]
        : null;

    const withCost = valid.filter(
      (c) => typeof c.tokenUsage?.estimatedCostUsd === 'number'
    );
    const cheapest =
      withCost.length > 0
        ? [...withCost].sort(
            (a, b) =>
              (a.tokenUsage?.estimatedCostUsd ?? 0) -
              (b.tokenUsage?.estimatedCostUsd ?? 0)
          )[0]
        : null;

    const longest = [...valid].sort(
      (a, b) => b.content.length - a.content.length
    )[0];

    return { fastest, cheapest, longest };
  }, [visibleCols]);

  const leaderboardRows = useMemo(() => {
    const stats = new Map<
      string,
      { modelId: string; wins: number; appearances: number }
    >();
    for (const vote of Object.values(compareVotes ?? {})) {
      for (const mId of vote.models ?? []) {
        const cur = stats.get(mId) ?? { modelId: mId, wins: 0, appearances: 0 };
        cur.appearances += 1;
        if (mId === vote.winnerModelId) {
          cur.wins += 1;
        }
        stats.set(mId, cur);
      }
    }
    return Array.from(stats.values()).sort(
      (a, b) => b.wins - a.wins || a.appearances - b.appearances
    );
  }, [compareVotes]);

  const diffComputation = useMemo(() => {
    if (!showDiff || visibleCols.length < 2) return null;
    const safeLeftIdx = Math.min(diffLeftIdx, visibleCols.length - 1);
    const safeRightIdx = Math.min(diffRightIdx, visibleCols.length - 1);
    const leftCol = visibleCols[safeLeftIdx];
    const rightCol = visibleCols[safeRightIdx];
    if (!leftCol || !rightCol) return null;
    return {
      leftCol,
      rightCol,
      leftIdx: safeLeftIdx,
      rightIdx: safeRightIdx,
      diff: computeLineDiff(leftCol.content, rightCol.content),
    };
  }, [showDiff, visibleCols, diffLeftIdx, diffRightIdx]);

  const handleColumnScroll = (sourceIdx: number) => {
    if (!syncedScroll || isSyncingScrollRef.current) return;
    const sourceEl = scrollRefs.current[sourceIdx];
    if (!sourceEl) return;
    const maxScroll = sourceEl.scrollHeight - sourceEl.clientHeight;
    const ratio = maxScroll > 0 ? sourceEl.scrollTop / maxScroll : 0;

    isSyncingScrollRef.current = true;
    scrollRefs.current.forEach((el, idx) => {
      if (!el || idx === sourceIdx) return;
      const targetMax = el.scrollHeight - el.clientHeight;
      el.scrollTop = targetMax > 0 ? ratio * targetMax : sourceEl.scrollTop;
    });
    requestAnimationFrame(() => {
      isSyncingScrollRef.current = false;
    });
  };

  const getDisplayName = (modelId: string | null, idx: number): string => {
    if (isBlindActive) return BLIND_LABELS[idx] ?? `Model ${idx + 1}`;
    const resolved = modelId ?? 'unknown';
    return (
      getModelById(resolved, customModels, liveFetchedModels)?.name ?? resolved
    );
  };

  const handleCopyColumn = async (col: UnifiedMessage) => {
    await navigator.clipboard.writeText(col.content);
    setCopiedId(col.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const triggerDownload = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportMarkdown = () => {
    const lines = [
      `# Looma Arena Comparison`,
      promptText ? `**Prompt:** ${promptText}` : '',
      currentVote
        ? `**Winner:** ${getModelById(currentVote.winnerModelId, customModels)?.name ?? currentVote.winnerModelId}${currentVote.note ? ` — ${currentVote.note}` : ''}`
        : '',
      '',
      ...visibleCols.flatMap((col, idx) => {
        const name = getDisplayName(col.modelId, idx);
        const tokens = col.tokenUsage
          ? `${col.tokenUsage.promptTokens + col.tokenUsage.completionTokens} tok`
          : '—';
        const cost = col.tokenUsage
          ? `$${col.tokenUsage.estimatedCostUsd.toFixed(4)}`
          : '—';
        const lat = formatLatency(col.compareLatencyMs) ?? '—';
        return [
          `## ${name}`,
          `_Latency: ${lat} | Tokens: ${tokens} | Cost: ${cost}_`,
          '',
          col.content,
          '',
        ];
      }),
    ];
    if (synthesis) {
      lines.push('## Synthesized Answer', '', synthesis.content);
    }
    triggerDownload(
      `arena-${compareGroupId.slice(0, 8)}.md`,
      lines.filter((l) => l !== undefined).join('\n'),
      'text/markdown;charset=utf-8'
    );
  };

  const handleExportCsv = () => {
    const headers = [
      'Model',
      'ModelId',
      'LatencyMs',
      'PromptTokens',
      'CompletionTokens',
      'EstimatedCostUsd',
      'Winner',
      'Response',
    ];
    const rows = visibleCols.map((col, idx) => {
      const name = getDisplayName(col.modelId, idx);
      return [
        escapeCsvCell(name),
        escapeCsvCell(col.modelId ?? ''),
        String(col.compareLatencyMs ?? ''),
        String(col.tokenUsage?.promptTokens ?? ''),
        String(col.tokenUsage?.completionTokens ?? ''),
        String(col.tokenUsage?.estimatedCostUsd ?? ''),
        col.modelId === currentVote?.winnerModelId ? 'yes' : 'no',
        escapeCsvCell(col.content),
      ].join(',');
    });
    triggerDownload(
      `arena-${compareGroupId.slice(0, 8)}.csv`,
      [headers.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  const gridColsClass =
    visibleCols.length === 4
      ? 'md:grid-cols-2 xl:grid-cols-4'
      : visibleCols.length === 3
        ? 'md:grid-cols-3'
        : 'md:grid-cols-2';

  return (
    <div className="space-y-4">
      {/* Arena Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Columns2 className="size-3.5 text-[var(--accent-primary)]" />
            <span>Arena · {visibleCols.length} Models</span>
          </div>

          <button
            type="button"
            onClick={() => setSyncedScroll((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
              syncedScroll
                ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            )}
          >
            <Link2 className="size-3" />
            <span>Sync Scroll</span>
          </button>

          <button
            type="button"
            onClick={() => toggleCompareBlind(compareGroupId)}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
              isBlindActive
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            )}
          >
            {isBlindActive ? (
              <EyeOff className="size-3" />
            ) : (
              <Eye className="size-3" />
            )}
            <span>{isBlindActive ? 'Blind Active' : 'Blind Mode'}</span>
          </button>

          {readyToCompare && (
            <button
              type="button"
              onClick={() => setShowDiff((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                showDiff
                  ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              )}
            >
              <FileDiff className="size-3" />
              <span>Diff View</span>
            </button>
          )}

          {/* Saved Lineups Popover */}
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="h-6 gap-1 rounded-full border-[var(--border-hairline)] px-2 text-[11px]"
                >
                  <BookmarkPlus className="size-3" />
                  <span>Lineups</span>
                </Button>
              }
            />
            <PopoverContent className="w-72 p-3" align="start">
              <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
                Saved Arena Lineups
              </div>
              <div className="space-y-1">
                {(savedCompareLineups ?? []).map((lineup) => (
                  <div
                    key={lineup.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-2 py-1"
                  >
                    <button
                      type="button"
                      onClick={() => applyCompareLineup(lineup.id)}
                      className="flex-1 truncate text-left text-[11px] font-medium hover:text-[var(--accent-primary)]"
                    >
                      {lineup.name}{' '}
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        ({lineup.models.length})
                      </span>
                    </button>
                    {!lineup.isPreset && (
                      <button
                        type="button"
                        aria-label={`Delete ${lineup.name}`}
                        onClick={() => deleteCompareLineup(lineup.id)}
                        className="text-[var(--text-muted)] hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-2.5 flex items-center gap-1.5">
                <input
                  value={newLineupName}
                  onChange={(e) => setNewLineupName(e.target.value)}
                  placeholder="Save current lineup..."
                  className="h-7 flex-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-[11px]"
                />
                <Button
                  type="button"
                  size="xs"
                  disabled={!newLineupName.trim() || compareModels.length < 2}
                  onClick={() => {
                    saveCompareLineup(newLineupName);
                    setNewLineupName('');
                  }}
                  className="h-7 px-2 text-[11px]"
                >
                  Save
                </Button>
              </div>
            </PopoverContent>
          </Popover>

          <button
            type="button"
            onClick={() => setShowLeaderboard((v) => !v)}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
              showLeaderboard
                ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            )}
          >
            <BarChart3 className="size-3" />
            <span>Leaderboard ({Object.keys(compareVotes ?? {}).length})</span>
          </button>
        </div>

        {/* Right Actions: Judge, Export, Synthesize */}
        <div className="flex flex-wrap items-center gap-1.5">
          {readyToCompare && threadId && (
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isStreaming || isSynthesizing}
                    className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
                  >
                    <Scale className="size-3 text-[var(--accent-primary)]" />
                    <span>Judge</span>
                  </Button>
                }
              />
              <PopoverContent className="w-72 p-3" align="end">
                <div className="mb-1.5 text-xs font-semibold">
                  Judge Model Evaluation
                </div>
                <p className="mb-2 text-[11px] text-[var(--text-secondary)]">
                  Score each column against custom criteria with reasoning.
                </p>
                <input
                  value={judgeCriteria}
                  onChange={(e) => setJudgeCriteria(e.target.value)}
                  placeholder="Criteria (e.g., correctness, conciseness)"
                  className="mb-2 h-8 w-full rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={isSynthesizing}
                  onClick={() =>
                    void judgeCompareGroup(threadId, compareGroupId, judgeCriteria)
                  }
                  className="w-full gap-1.5 text-xs"
                >
                  <Scale className="size-3.5" />
                  <span>{isSynthesizing ? 'Judging...' : 'Score Columns'}</span>
                </Button>
              </PopoverContent>
            </Popover>
          )}

          {readyToCompare && (
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 border-[var(--border-hairline)] text-xs"
                  >
                    <Download className="size-3" />
                    <span>Export</span>
                  </Button>
                }
              />
              <PopoverContent className="w-40 p-1.5" align="end">
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-subtle)]"
                >
                  Markdown (.md)
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-[var(--bg-subtle)]"
                >
                  Spreadsheet (.csv)
                </button>
              </PopoverContent>
            </Popover>
          )}

          {onSynthesize && readyToCompare && !synthesis && !hasSynthesis && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isStreaming || isSynthesizing}
              onClick={onSynthesize}
              className="h-7 gap-1.5 border-[var(--border-hairline)] text-xs"
            >
              <Sparkles className="size-3 text-[var(--accent-primary)]" />
              {isSynthesizing ? 'Synthesizing...' : 'Synthesize Best Answer'}
            </Button>
          )}
        </div>
      </div>

      {/* Summary Bar */}
      {summaryStats && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-3 py-1.5 text-[11px]">
          <span className="font-mono uppercase tracking-wider text-[var(--text-muted)]">
            Summary:
          </span>
          {summaryStats.fastest && (
            <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[var(--text-primary)] ring-1 ring-[var(--border-hairline)]">
              <Zap className="size-3 text-amber-500" />
              Fastest:{' '}
              {getDisplayName(
                summaryStats.fastest.modelId,
                visibleCols.indexOf(summaryStats.fastest)
              )}{' '}
              ({formatLatency(summaryStats.fastest.compareLatencyMs)})
            </span>
          )}
          {summaryStats.cheapest && (
            <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[var(--text-primary)] ring-1 ring-[var(--border-hairline)]">
              Cheapest:{' '}
              {getDisplayName(
                summaryStats.cheapest.modelId,
                visibleCols.indexOf(summaryStats.cheapest)
              )}{' '}
              ($
              {(
                summaryStats.cheapest.tokenUsage?.estimatedCostUsd ?? 0
              ).toFixed(4)}
              )
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[var(--text-primary)] ring-1 ring-[var(--border-hairline)]">
            Longest:{' '}
            {getDisplayName(
              summaryStats.longest.modelId,
              visibleCols.indexOf(summaryStats.longest)
            )}{' '}
            ({summaryStats.longest.content.length} chars)
          </span>
          {currentVote && (
            <span className="inline-flex items-center gap-1 rounded bg-[var(--accent-primary)]/12 px-2 py-0.5 font-medium text-[var(--accent-primary)]">
              <Trophy className="size-3" />
              Winner:{' '}
              {getModelById(currentVote.winnerModelId, customModels)?.name ??
                currentVote.winnerModelId}
            </span>
          )}
        </div>
      )}

      {/* Personal Leaderboard Drawer */}
      {showLeaderboard && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Trophy className="size-3.5 text-amber-500" />
              <span>Personal Arena Leaderboard</span>
            </div>
            <span className="font-mono text-[11px] text-[var(--text-muted)]">
              {Object.keys(compareVotes ?? {}).length} votes logged
            </span>
          </div>
          {leaderboardRows.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Vote on winning columns below to build your personal model rankings.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 md:grid-cols-3">
              {leaderboardRows.map((row, rank) => {
                const winPct = Math.round((row.wins / row.appearances) * 100);
                const def = getModelById(row.modelId, customModels);
                return (
                  <div
                    key={row.modelId}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium">
                      #{rank + 1} {def?.name ?? row.modelId}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                      {row.wins}/{row.appearances} ({winPct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Judge Model Evaluation Card */}
      {judgeResult && (
        <div className="rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--accent-primary)]/[0.06] p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Scale className="size-3.5 text-[var(--accent-primary)]" />
              <span>
                Judge Verdict:{' '}
                {getModelById(judgeResult.winnerModelId, customModels)?.name ??
                  judgeResult.winnerModelId}
              </span>
            </div>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              {judgeResult.criteria}
            </span>
          </div>
          <p className="mb-2 text-xs text-[var(--text-secondary)]">
            {judgeResult.summary}
          </p>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {judgeResult.scores.map((s) => (
              <div
                key={s.modelId}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px]"
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>
                    {getModelById(s.modelId, customModels)?.name ?? s.modelId}
                  </span>
                  <span className="font-mono text-[var(--accent-primary)]">
                    {s.score.toFixed(1)}/10
                  </span>
                </div>
                <p className="mt-0.5 text-[var(--text-secondary)]">
                  {s.reasoning}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Line-by-Line Diff Panel */}
      {diffComputation && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <FileDiff className="size-3.5 text-[var(--accent-primary)]" />
              <span className="font-semibold">Response Diff</span>
              <select
                aria-label="Diff base column"
                value={diffComputation.leftIdx}
                onChange={(e) => setDiffLeftIdx(Number(e.target.value))}
                className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 text-[11px]"
              >
                {visibleCols.map((col, idx) => (
                  <option key={col.id} value={idx}>
                    {getDisplayName(col.modelId, idx)}
                  </option>
                ))}
              </select>
              <span className="text-[var(--text-muted)]">vs</span>
              <select
                aria-label="Diff comparison column"
                value={diffComputation.rightIdx}
                onChange={(e) => setDiffRightIdx(Number(e.target.value))}
                className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 text-[11px]"
              >
                {visibleCols.map((col, idx) => (
                  <option key={col.id} value={idx}>
                    {getDisplayName(col.modelId, idx)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className="text-emerald-600 dark:text-emerald-400">
                +{diffComputation.diff.added}
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                −{diffComputation.diff.removed}
              </span>
            </div>
          </div>
          <div className="max-h-60 overflow-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 font-mono text-[11px]">
            {diffComputation.diff.lines.map((line, i) => (
              <div
                key={i}
                className={cn(
                  'px-2.5 py-0.5 whitespace-pre-wrap',
                  line.kind === 'add' &&
                    'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
                  line.kind === 'remove' &&
                    'bg-rose-500/12 text-rose-700 dark:text-rose-300'
                )}
              >
                <span className="mr-2 inline-block w-3 select-none opacity-60">
                  {line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' '}
                </span>
                {line.text || ' '}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Vote Reason Note Field (optional quick input when voting) */}
      {readyToCompare && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={voteNoteDraft}
            onChange={(e) => setVoteNoteDraft(e.target.value)}
            placeholder="Optional vote note (e.g., cleaner error handling)..."
            className="h-7 flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs placeholder:text-[var(--text-muted)]"
          />
        </div>
      )}

      {/* Mobile Stacked vs Tabbed Column Switcher (<768px) */}
      {visibleCols.length > 1 && (
        <div className="space-y-2 md:hidden">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
              Mobile View
            </span>
            <div className="flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMobileLayout('stacked')}
                className={cn(
                  'min-h-[32px] rounded px-2.5 py-0.5 font-medium',
                  mobileLayout === 'stacked'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                Stacked
              </button>
              <button
                type="button"
                onClick={() => setMobileLayout('tabs')}
                className={cn(
                  'min-h-[32px] rounded px-2.5 py-0.5 font-medium',
                  mobileLayout === 'tabs'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                Tabbed
              </button>
            </div>
          </div>

          {mobileLayout === 'tabs' && (
            <div className="flex gap-1 overflow-x-auto pb-1" role="tablist">
              {visibleCols.map((col, idx) => (
                <button
                  key={col.id}
                  type="button"
                  role="tab"
                  aria-selected={Math.min(mobileTabIdx, visibleCols.length - 1) === idx}
                  onClick={() => setMobileTabIdx(idx)}
                  className={cn(
                    'min-h-[44px] shrink-0 rounded-lg border px-3 text-xs font-medium',
                    Math.min(mobileTabIdx, visibleCols.length - 1) === idx
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                  )}
                >
                  {getDisplayName(col.modelId, idx)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Parallel Comparison Columns Grid */}
      <div className={cn('grid grid-cols-1 gap-3.5', gridColsClass)}>
        {visibleCols.map((col, idx) => {
          const resolvedColModelId = col.modelId
            ? resolveActiveModelId(col.modelId)
            : '';
          const model = resolvedColModelId
            ? getModelById(resolvedColModelId, customModels, liveFetchedModels)
            : undefined;
          const displayName = getDisplayName(col.modelId, idx);
          const isColError = Boolean(col.isError || col.content.startsWith('Error:'));
          const isExpanded = expandedColId === col.id;
          const isWinner =
            Boolean(currentVote) &&
            currentVote?.winnerModelId === col.modelId;
          const latStr = formatLatency(col.compareLatencyMs);
          const totalTok = col.tokenUsage
            ? col.tokenUsage.promptTokens + col.tokenUsage.completionTokens
            : 0;
          const hiddenOnMobileTab =
            mobileLayout === 'tabs' &&
            Math.min(mobileTabIdx, visibleCols.length - 1) !== idx;

          return (
            <div
              key={col.id}
              className={cn(
                'flex flex-col rounded-2xl border bg-[var(--bg-surface)] p-4 transition-all',
                hiddenOnMobileTab && 'hidden md:flex',
                isExpanded && 'col-span-full',
                isWinner
                  ? 'border-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/25'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              {/* Column Header */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  {!isBlindActive && model?.iconPath ? (
                    <Image
                      src={model.iconPath}
                      alt={model.provider}
                      width={16}
                      height={16}
                    />
                  ) : (
                    <Columns2 className="size-3.5 text-[var(--text-muted)]" />
                  )}
                  <span className="truncate text-xs font-semibold">
                    {displayName}
                  </span>
                  {col.fallbackInfo && !isBlindActive && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                    >
                      Fallback
                    </Badge>
                  )}
                  {isWinner && (
                    <Badge
                      variant="secondary"
                      className="gap-1 bg-[var(--accent-primary)]/15 text-[10px] text-[var(--accent-primary)]"
                    >
                      <Award className="size-2.5" />
                      Winner
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {latStr && (
                    <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      {latStr}
                    </span>
                  )}
                  {totalTok > 0 && (
                    <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      · {totalTok.toLocaleString()} tok · $
                      {col.tokenUsage!.estimatedCostUsd.toFixed(4)}
                    </span>
                  )}
                  {col.content && (
                    <button
                      type="button"
                      onClick={() => void handleCopyColumn(col)}
                      aria-label={`Copy ${displayName} response`}
                      className="ml-1 rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      {copiedId === col.id ? (
                        <Check className="size-3 text-[var(--status-live)]" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedColId((cur) => (cur === col.id ? null : col.id))
                    }
                    aria-label={
                      isExpanded
                        ? `Collapse ${displayName}`
                        : `Expand ${displayName} to full width`
                    }
                    title={isExpanded ? 'Collapse column' : 'Expand full width'}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    {isExpanded ? (
                      <Minimize2 className="size-3" />
                    ) : (
                      <Maximize2 className="size-3" />
                    )}
                  </button>
                </div>
              </div>

              {/* Synced Scroll Body */}
              <div
                ref={(el) => {
                  scrollRefs.current[idx] = el;
                }}
                onScroll={() => handleColumnScroll(idx)}
                className={cn(
                  'min-h-[120px] flex-1 overflow-y-auto pr-1 text-sm',
                  !isExpanded && 'max-h-[460px]'
                )}
              >
                {isColError ? (() => {
                  const colErr = toUserFriendlyError(
                    col.content || 'Column failed to stream.'
                  );
                  const isDetailsOpen = expandedErrorColId === col.id;
                  return (
                    <div
                      role="alert"
                      className="flex flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>{colErr.title}</span>
                      </div>
                      <p className="text-[11px] leading-relaxed opacity-90">
                        {colErr.description}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {threadId && col.modelId && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              void retryCompareColumn(
                                threadId,
                                compareGroupId,
                                col.modelId!
                              )
                            }
                            className="h-6 gap-1 border-destructive/40 bg-[var(--bg-surface)] text-destructive hover:bg-destructive/10"
                          >
                            <RefreshCw className="size-3" />
                            <span>Retry</span>
                          </Button>
                        )}
                        {colErr.rawDetails && (
                          <button
                            type="button"
                            aria-expanded={isDetailsOpen}
                            onClick={() =>
                              setExpandedErrorColId((cur) =>
                                cur === col.id ? null : col.id
                              )
                            }
                            className="inline-flex h-6 items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-2 font-mono text-[10px] hover:bg-destructive/15"
                          >
                            <span>Details</span>
                            <ChevronDown
                              className={cn(
                                'size-3 transition-transform',
                                !isDetailsOpen && '-rotate-90'
                              )}
                            />
                          </button>
                        )}
                      </div>
                      {isDetailsOpen && colErr.rawDetails && (
                        <pre className="w-full max-h-28 overflow-auto rounded-lg border border-destructive/25 bg-[var(--bg-canvas)]/90 p-2 font-mono text-[10px] whitespace-pre-wrap break-all text-[var(--text-secondary)]">
                          {colErr.rawDetails}
                        </pre>
                      )}
                    </div>
                  );
                })() : col.content ? (
                  <MarkdownRenderer content={col.content} />
                ) : (
                  <div className="space-y-2 py-2">
                    <div className="h-3 w-4/5 animate-pulse rounded bg-slate-200/70 dark:bg-slate-800/70" />
                    <div className="h-3 w-3/5 animate-pulse rounded bg-slate-200/70 dark:bg-slate-800/70" />
                  </div>
                )}
              </div>

              {/* Column Footer: Vote Winner & Use This Answer */}
              {!isColError && col.content.trim().length > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={isWinner ? 'secondary' : 'outline'}
                    onClick={() =>
                      col.modelId &&
                      voteCompareWinner({
                        compareGroupId,
                        winnerModelId: col.modelId,
                        models: visibleCols
                          .map((c) => c.modelId)
                          .filter((id): id is string => Boolean(id)),
                        note: voteNoteDraft,
                        promptPreview: promptText.slice(0, 80),
                      })
                    }
                    className="h-6 gap-1 border-[var(--border-hairline)] text-[11px]"
                  >
                    <Trophy
                      className={cn(
                        'size-3',
                        isWinner ? 'text-amber-500' : 'text-[var(--text-muted)]'
                      )}
                    />
                    <span>{isWinner ? 'Voted Winner' : 'Vote Winner'}</span>
                  </Button>

                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      if (!col.modelId) return;
                      continueWithCompareModel(
                        col.modelId,
                        threadId || undefined
                      );
                    }}
                    className="h-6 gap-1 text-[11px] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/10"
                  >
                    <span>Use this answer</span>
                    <ArrowRight className="size-3" />
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Shared Citations */}
      {effectiveCitations.length > 0 && (
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-3">
          <CitationPills citations={effectiveCitations} />
        </div>
      )}

      {/* Auto-Synthesis Card */}
      {synthesis && <SynthesisCard message={synthesis} />}
    </div>
  );
}
