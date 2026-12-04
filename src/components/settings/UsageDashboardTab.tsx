'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Download, Sparkles } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function UsageDashboardTab() {
  const {
    sessionTokens,
    sessionInputTokens,
    sessionOutputTokens,
    sessionCachedTokens,
    sessionCostUsd,
    sessionUsageByModel,
    usageEvents,
    routingLogs,
    budgetCapUsd,
    customModels,
    setBudgetCapUsd,
  } = useWorkspaceStore(
    useShallow((s) => ({
      sessionTokens: s.sessionTokens,
      sessionInputTokens: s.sessionInputTokens,
      sessionOutputTokens: s.sessionOutputTokens,
      sessionCachedTokens: s.sessionCachedTokens,
      sessionCostUsd: s.sessionCostUsd,
      sessionUsageByModel: s.sessionUsageByModel,
      usageEvents: s.usageEvents,
      routingLogs: s.routingLogs,
      budgetCapUsd: s.budgetCapUsd,
      customModels: s.customModels,
      setBudgetCapUsd: s.setBudgetCapUsd,
    }))
  );

  const [capInput, setCapInput] = useState(
    budgetCapUsd ? String(budgetCapUsd) : ''
  );

  const metrics = useMemo(() => {
    const events = usageEvents ?? [];
    const latestMs = Date.parse(events[0]?.createdAt ?? '2026-12-04T00:00:00Z');
    const latestDate = Number.isFinite(latestMs)
      ? new Date(latestMs).toISOString().slice(0, 10)
      : '';
    const latestMonth = latestDate.slice(0, 7);

    let dailySpend = 0;
    let monthlySpend = 0;
    let totalRecorded = 0;

    for (const ev of events) {
      const cost = Number.isFinite(ev.costUsd) ? ev.costUsd : 0;
      totalRecorded += cost;
      const evDay = ev.createdAt.slice(0, 10);
      if (latestDate && evDay === latestDate) {
        dailySpend += cost;
      }
      if (latestMonth && evDay.slice(0, 7) === latestMonth) {
        monthlySpend += cost;
      }
    }

    if (events.length === 0 && sessionCostUsd > 0) {
      dailySpend = sessionCostUsd;
      monthlySpend = sessionCostUsd;
      totalRecorded = sessionCostUsd;
    }

    const totalSaved = (routingLogs ?? []).reduce(
      (sum, entry) => sum + (entry.estimatedSavingsUsd ?? 0),
      0
    );

    const topModels = Object.values(sessionUsageByModel ?? {}).sort(
      (a, b) => b.costUsd - a.costUsd || b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens)
    );

    return {
      dailySpend,
      monthlySpend,
      totalRecorded,
      totalSaved,
      topModels,
    };
  }, [usageEvents, routingLogs, sessionUsageByModel, sessionCostUsd]);

  const budgetRatio =
    budgetCapUsd && budgetCapUsd > 0
      ? Math.min(100, Math.round((metrics.monthlySpend / budgetCapUsd) * 100))
      : 0;

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'ThreadId',
      'ModelId',
      'InputTokens',
      'OutputTokens',
      'CachedTokens',
      'EstimatedCostUsd',
    ];
    const rows = (usageEvents ?? []).map((ev) =>
      [
        ev.createdAt,
        ev.threadId ?? '',
        ev.modelId,
        String(ev.inputTokens),
        String(ev.outputTokens),
        String(ev.cachedTokens ?? 0),
        ev.costUsd.toFixed(6),
      ].join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `looma-usage-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <BarChart3 className="size-4 text-[var(--accent-primary)]" />
            Usage & Spend Analytics
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Track token spend, Auto-Route savings, and monthly budget thresholds.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExportCsv}
          className="h-8 gap-1.5 text-xs"
        >
          <Download className="size-3.5" />
          Export CSV
        </Button>
      </div>

      {/* Budget Alert Banner */}
      {budgetCapUsd && budgetRatio >= 80 && (
        <div
          role="alert"
          className={cn(
            'flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs',
            budgetRatio >= 100
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
          )}
        >
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            {budgetRatio >= 100
              ? `Monthly budget cap ($${budgetCapUsd.toFixed(2)}) reached ($${metrics.monthlySpend.toFixed(4)} spent).`
              : `Approaching monthly budget cap: ${budgetRatio}% used ($${metrics.monthlySpend.toFixed(4)} / $${budgetCapUsd.toFixed(2)}).`}
          </span>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Daily Spend
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
            ${metrics.dailySpend.toFixed(4)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Monthly Spend
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
            ${metrics.monthlySpend.toFixed(4)}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3.5">
          <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
            Total Tokens
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums">
            {sessionTokens.toLocaleString()}
          </div>
          <div className="font-mono text-[10px] text-[var(--text-muted)]">
            In {sessionInputTokens.toLocaleString()} · Out{' '}
            {sessionOutputTokens.toLocaleString()} · Cache{' '}
            {(sessionCachedTokens ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3.5">
          <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-[var(--status-live)]">
            <Sparkles className="size-3" />
            Auto-Route Saved
          </div>
          <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[var(--status-live)]">
            ${metrics.totalSaved.toFixed(4)}
          </div>
        </div>
      </div>

      {/* Monthly Budget Cap & Progress */}
      <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold">Monthly Budget Alert Cap</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Show an alert warning at 80% and cap warning at 100% spend.
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min="0"
              step="1"
              value={capInput}
              onChange={(e) => setCapInput(e.target.value)}
              placeholder="e.g. 25"
              aria-label="Monthly budget cap USD"
              className="h-8 w-24 font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const n = Number(capInput);
                setBudgetCapUsd(capInput.trim() && Number.isFinite(n) && n > 0 ? n : null);
              }}
              className="h-8 text-xs"
            >
              Set Cap
            </Button>
          </div>
        </div>

        {budgetCapUsd && (
          <div className="space-y-1">
            <div className="flex justify-between font-mono text-[11px] text-[var(--text-secondary)]">
              <span>${metrics.monthlySpend.toFixed(4)} spent</span>
              <span>
                Cap: ${budgetCapUsd.toFixed(2)} ({budgetRatio}%)
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  budgetRatio >= 100
                    ? 'bg-destructive'
                    : budgetRatio >= 80
                      ? 'bg-amber-500'
                      : 'bg-[var(--accent-primary)]'
                )}
                style={{ width: `${Math.max(4, budgetRatio)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Top Models Breakdown */}
      <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Top Models (Current Session)
        </div>
        {metrics.topModels.length === 0 ? (
          <p className="py-4 text-center text-xs text-[var(--text-muted)]">
            No token usage recorded yet. Send a message or comparison to view per-model analytics.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {metrics.topModels.map((entry) => {
              const def = getModelById(
                resolveActiveModelId(entry.modelId),
                customModels
              );
              return (
                <div
                  key={entry.modelId}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                >
                  <span className="font-medium">{def?.name ?? entry.modelId}</span>
                  <div className="flex items-center gap-3 font-mono text-[11px] text-[var(--text-secondary)]">
                    <span>In: {entry.inputTokens.toLocaleString()}</span>
                    <span>Out: {entry.outputTokens.toLocaleString()}</span>
                    <span>Cache: {(entry.cachedTokens ?? 0).toLocaleString()}</span>
                    <span className="font-semibold text-[var(--text-primary)]">
                      ${entry.costUsd.toFixed(4)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
