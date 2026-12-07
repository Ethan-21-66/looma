'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Download, Sparkles } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  isClerkSessionSignedIn,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';

interface ServerUsagePayload {
  dailySpendUsd: number;
  monthlySpendUsd: number;
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  autoRouteSavingsUsd: number;
  topModels: Array<{
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    costUsd: number;
  }>;
  spendByWorkspace: Array<{
    workspaceId: string;
    costUsd: number;
  }>;
}

export function UsageDashboardTab() {
  const {
    sessionInputTokens,
    sessionOutputTokens,
    sessionCachedTokens,
    sessionCostUsd,
    sessionUsageByModel,
    usageEvents,
    routingLogs,
    budgetCapUsd,
    dailyBudgetCapUsd,
    workspaceBudgetCaps,
    workspaces,
    activeWorkspaceId,
    customModels,
    setBudgetCapUsd,
    setDailyBudgetCapUsd,
    setWorkspaceBudgetCapUsd,
  } = useWorkspaceStore(
    useShallow((s) => ({
      sessionInputTokens: s.sessionInputTokens,
      sessionOutputTokens: s.sessionOutputTokens,
      sessionCachedTokens: s.sessionCachedTokens,
      sessionCostUsd: s.sessionCostUsd,
      sessionUsageByModel: s.sessionUsageByModel,
      usageEvents: s.usageEvents,
      routingLogs: s.routingLogs,
      budgetCapUsd: s.budgetCapUsd,
      dailyBudgetCapUsd: s.dailyBudgetCapUsd,
      workspaceBudgetCaps: s.workspaceBudgetCaps,
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      customModels: s.customModels,
      setBudgetCapUsd: s.setBudgetCapUsd,
      setDailyBudgetCapUsd: s.setDailyBudgetCapUsd,
      setWorkspaceBudgetCapUsd: s.setWorkspaceBudgetCapUsd,
    }))
  );

  const [serverUsage, setServerUsage] = useState<ServerUsagePayload | null>(
    null
  );
  const [capInput, setCapInput] = useState(
    budgetCapUsd ? String(budgetCapUsd) : ''
  );
  const [dailyCapInput, setDailyCapInput] = useState(
    dailyBudgetCapUsd ? String(dailyBudgetCapUsd) : ''
  );
  const [selectedWsCapId, setSelectedWsCapId] = useState(activeWorkspaceId);
  const [wsCapInput, setWsCapInput] = useState(
    workspaceBudgetCaps?.[activeWorkspaceId]
      ? String(workspaceBudgetCaps[activeWorkspaceId])
      : ''
  );

  useEffect(() => {
    if (!isClerkSessionSignedIn()) return;
    let active = true;
    fetch('/api/usage')
      .then((r) => (r.ok ? (r.json() as Promise<ServerUsagePayload>) : null))
      .then((data) => {
        if (active && data) {
          setServerUsage(data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const metrics = useMemo(() => {
    const events = usageEvents ?? [];
    const latestMs = Date.parse(events[0]?.createdAt ?? '2026-12-04T00:00:00Z');
    const latestDate = Number.isFinite(latestMs)
      ? new Date(latestMs).toISOString().slice(0, 10)
      : '';
    const latestMonth = latestDate.slice(0, 7);

    let localDailySpend = 0;
    let localMonthlySpend = 0;
    for (const ev of events) {
      const cost = Number.isFinite(ev.costUsd) ? ev.costUsd : 0;
      const evDay = ev.createdAt.slice(0, 10);
      if (latestDate && evDay === latestDate) localDailySpend += cost;
      if (latestMonth && evDay.slice(0, 7) === latestMonth) localMonthlySpend += cost;
    }

    if (events.length === 0 && sessionCostUsd > 0) {
      localDailySpend = sessionCostUsd;
      localMonthlySpend = sessionCostUsd;
    }

    const dailySpend = Math.max(
      localDailySpend,
      serverUsage?.dailySpendUsd ?? 0
    );
    const monthlySpend = Math.max(
      localMonthlySpend,
      serverUsage?.monthlySpendUsd ?? 0
    );

    const localSaved = (routingLogs ?? []).reduce(
      (sum, entry) => sum + (entry.estimatedSavingsUsd ?? 0),
      0
    );
    const totalSaved = Math.max(
      localSaved,
      serverUsage?.autoRouteSavingsUsd ?? 0
    );

    const inputTokens = Math.max(
      sessionInputTokens,
      serverUsage?.inputTokens ?? 0
    );
    const outputTokens = Math.max(
      sessionOutputTokens,
      serverUsage?.outputTokens ?? 0
    );
    const cachedTokens = Math.max(
      sessionCachedTokens ?? 0,
      serverUsage?.cachedTokens ?? 0
    );

    const mergedModelsMap = new Map<
      string,
      {
        modelId: string;
        inputTokens: number;
        outputTokens: number;
        cachedTokens: number;
        costUsd: number;
      }
    >();
    for (const row of serverUsage?.topModels ?? []) {
      mergedModelsMap.set(row.modelId, { ...row });
    }
    for (const entry of Object.values(sessionUsageByModel ?? {})) {
      const existing = mergedModelsMap.get(entry.modelId);
      if (!existing || entry.costUsd > existing.costUsd) {
        mergedModelsMap.set(entry.modelId, {
          modelId: entry.modelId,
          inputTokens: entry.inputTokens,
          outputTokens: entry.outputTokens,
          cachedTokens: entry.cachedTokens ?? 0,
          costUsd: entry.costUsd,
        });
      }
    }

    const topModels = Array.from(mergedModelsMap.values()).sort(
      (a, b) =>
        b.costUsd - a.costUsd ||
        b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens)
    );

    const selectedWsSpend =
      serverUsage?.spendByWorkspace?.find(
        (w) => w.workspaceId === selectedWsCapId
      )?.costUsd ?? 0;

    return {
      dailySpend,
      monthlySpend,
      totalSaved,
      inputTokens,
      outputTokens,
      cachedTokens,
      topModels,
      selectedWsSpend,
    };
  }, [
    usageEvents,
    routingLogs,
    sessionUsageByModel,
    sessionCostUsd,
    sessionInputTokens,
    sessionOutputTokens,
    sessionCachedTokens,
    serverUsage,
    selectedWsCapId,
  ]);

  const budgetRatio =
    budgetCapUsd && budgetCapUsd > 0
      ? Math.min(100, Math.round((metrics.monthlySpend / budgetCapUsd) * 100))
      : 0;
  const dailyBudgetRatio =
    dailyBudgetCapUsd && dailyBudgetCapUsd > 0
      ? Math.min(100, Math.round((metrics.dailySpend / dailyBudgetCapUsd) * 100))
      : 0;
  const activeWsCap = workspaceBudgetCaps?.[selectedWsCapId] ?? null;
  const wsBudgetRatio =
    activeWsCap && activeWsCap > 0
      ? Math.min(100, Math.round((metrics.selectedWsSpend / activeWsCap) * 100))
      : 0;

  const totalTokens = metrics.inputTokens + metrics.outputTokens;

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
    const rows =
      (usageEvents ?? []).length > 0
        ? usageEvents.map((ev) =>
            [
              ev.createdAt,
              ev.threadId ?? '',
              ev.modelId,
              String(ev.inputTokens),
              String(ev.outputTokens),
              String(ev.cachedTokens ?? 0),
              ev.costUsd.toFixed(6),
            ].join(',')
          )
        : metrics.topModels.map((m) =>
            [
              new Date().toISOString(),
              '',
              m.modelId,
              String(m.inputTokens),
              String(m.outputTokens),
              String(m.cachedTokens),
              m.costUsd.toFixed(6),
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
            Usage &amp; Spend Analytics
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Aggregated from <code>routing_logs</code> &amp; <code>messages</code>{' '}
            with daily, monthly, and per-workspace budget caps.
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

      {/* Budget Alert Banners */}
      {(budgetRatio >= 80 || dailyBudgetRatio >= 80 || wsBudgetRatio >= 80) && (
        <div
          role="alert"
          className={cn(
            'flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs',
            budgetRatio >= 100 || dailyBudgetRatio >= 100 || wsBudgetRatio >= 100
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
          )}
        >
          <AlertTriangle className="size-4 shrink-0" />
          <span>
            {budgetRatio >= 100
              ? `Monthly budget cap ($${budgetCapUsd!.toFixed(2)}) reached ($${metrics.monthlySpend.toFixed(4)} spent).`
              : budgetRatio >= 80
                ? `Approaching monthly budget cap: ${budgetRatio}% used ($${metrics.monthlySpend.toFixed(4)} / $${budgetCapUsd!.toFixed(2)}).`
                : dailyBudgetRatio >= 100
                  ? `Daily budget cap ($${dailyBudgetCapUsd!.toFixed(2)}) reached.`
                  : dailyBudgetRatio >= 80
                    ? `Approaching daily budget cap: ${dailyBudgetRatio}% used.`
                    : `Workspace budget alert: ${wsBudgetRatio}% used.`}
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
            {totalTokens.toLocaleString()}
          </div>
          <div className="font-mono text-[10px] text-[var(--text-muted)]">
            In {metrics.inputTokens.toLocaleString()} · Out{' '}
            {metrics.outputTokens.toLocaleString()} · Cache{' '}
            {metrics.cachedTokens.toLocaleString()}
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

      {/* Budget Caps (Daily, Monthly & Per-Workspace) */}
      <div className="grid gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:grid-cols-3">
        <div className="space-y-2">
          <div className="text-xs font-semibold">Daily Cap (USD)</div>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min="0"
              step="0.5"
              value={dailyCapInput}
              onChange={(e) => setDailyCapInput(e.target.value)}
              placeholder="e.g. 5"
              aria-label="Daily budget cap USD"
              className="h-8 flex-1 font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const n = Number(dailyCapInput);
                setDailyBudgetCapUsd(
                  dailyCapInput.trim() && Number.isFinite(n) && n > 0 ? n : null
                );
              }}
              className="h-8 text-xs"
            >
              Save
            </Button>
          </div>
          {dailyBudgetCapUsd && (
            <div className="font-mono text-[10px] text-[var(--text-muted)]">
              ${metrics.dailySpend.toFixed(4)} / ${dailyBudgetCapUsd.toFixed(2)} ({dailyBudgetRatio}%)
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold">Monthly Cap (USD)</div>
          <div className="flex items-center gap-1.5">
            <Input
              type="number"
              min="0"
              step="1"
              value={capInput}
              onChange={(e) => setCapInput(e.target.value)}
              placeholder="e.g. 25"
              aria-label="Monthly budget cap USD"
              className="h-8 flex-1 font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const n = Number(capInput);
                setBudgetCapUsd(
                  capInput.trim() && Number.isFinite(n) && n > 0 ? n : null
                );
              }}
              className="h-8 text-xs"
            >
              Save
            </Button>
          </div>
          {budgetCapUsd && (
            <div className="font-mono text-[10px] text-[var(--text-muted)]">
              ${metrics.monthlySpend.toFixed(4)} / ${budgetCapUsd.toFixed(2)} ({budgetRatio}%)
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold">Workspace Cap</div>
          <div className="flex items-center gap-1.5">
            <select
              aria-label="Select workspace for budget cap"
              value={selectedWsCapId}
              onChange={(e) => {
                const wsId = e.target.value;
                setSelectedWsCapId(wsId);
                const cur = workspaceBudgetCaps?.[wsId];
                setWsCapInput(cur ? String(cur) : '');
              }}
              className="h-8 min-w-0 flex-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-xs"
            >
              {workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
            <Input
              type="number"
              min="0"
              step="1"
              value={wsCapInput}
              onChange={(e) => setWsCapInput(e.target.value)}
              placeholder="$"
              aria-label="Workspace budget cap USD"
              className="h-8 w-16 font-mono text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const n = Number(wsCapInput);
                setWorkspaceBudgetCapUsd(
                  selectedWsCapId,
                  wsCapInput.trim() && Number.isFinite(n) && n > 0 ? n : null
                );
              }}
              className="h-8 text-xs"
            >
              Set
            </Button>
          </div>
          {activeWsCap && (
            <div className="font-mono text-[10px] text-[var(--text-muted)]">
              ${metrics.selectedWsSpend.toFixed(4)} / ${activeWsCap.toFixed(2)} ({wsBudgetRatio}%)
            </div>
          )}
        </div>
      </div>

      {/* Top Models Breakdown */}
      <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Top Models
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
