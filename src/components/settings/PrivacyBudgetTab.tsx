'use client';

import { useState } from 'react';
import { Database, Download, ShieldAlert, SlidersHorizontal, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { RoutingPolicy } from '@/types/ai';

const ROUTING_POLICIES: Array<{
  value: RoutingPolicy;
  label: string;
  description: string;
}> = [
  {
    value: 'best_quality',
    label: 'Best Quality',
    description: 'Prioritize strongest reasoning and output fidelity.',
  },
  {
    value: 'fastest',
    label: 'Fastest',
    description: 'Minimize time-to-first-token and latency.',
  },
  {
    value: 'cheapest',
    label: 'Cheapest',
    description: 'Prefer lower-cost models for routine prompts.',
  },
  {
    value: 'privacy_first',
    label: 'Privacy-First',
    description: 'Prefer local or zero-retention endpoints.',
  },
];

export function PrivacyBudgetTab() {
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const {
    privacyMode,
    setPrivacyMode,
    routingPolicy,
    setRoutingPolicy,
    budgetCapUsd,
    setBudgetCapUsd,
    dailyBudgetCapUsd,
    setDailyBudgetCapUsd,
    activeThreadId,
    messagesByThread,
    compressThreadContextNow,
    clearAllWorkspaceData,
  } = useWorkspaceStore(
    useShallow((s) => ({
      privacyMode: s.privacyMode,
      setPrivacyMode: s.setPrivacyMode,
      routingPolicy: s.routingPolicy,
      setRoutingPolicy: s.setRoutingPolicy,
      budgetCapUsd: s.budgetCapUsd,
      setBudgetCapUsd: s.setBudgetCapUsd,
      dailyBudgetCapUsd: s.dailyBudgetCapUsd,
      setDailyBudgetCapUsd: s.setDailyBudgetCapUsd,
      activeThreadId: s.activeThreadId,
      messagesByThread: s.messagesByThread,
      compressThreadContextNow: s.compressThreadContextNow,
      clearAllWorkspaceData: s.clearAllWorkspaceData,
    }))
  );

  const [dailyCapInput, setDailyCapInput] = useState(
    dailyBudgetCapUsd ? String(dailyBudgetCapUsd) : ''
  );
  const [monthlyCapInput, setMonthlyCapInput] = useState(
    budgetCapUsd ? String(budgetCapUsd) : ''
  );

  const handleExportAllData = () => {
    const s = useWorkspaceStore.getState();
    const exportObj = {
      exportedAt: new Date().toISOString(),
      workspaces: s.workspaces,
      threads: s.threads,
      messagesByThread: s.messagesByThread,
      artifactsById: s.artifactsById,
      promptPresets: s.promptPresets,
      compareVotes: s.compareVotes,
      routingLogs: s.routingLogs,
      usageEvents: s.usageEvents,
    };
    const blob = new Blob([JSON.stringify(exportObj, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `looma-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success('Exported complete workspace backup (.json)');
  };

  const handleSaveDailyCap = () => {
    const parsed = Number(dailyCapInput);
    const next =
      dailyCapInput.trim() && Number.isFinite(parsed) && parsed > 0
        ? parsed
        : null;
    setDailyBudgetCapUsd(next);
    toast.success(
      next ? `Daily budget cap set to $${next.toFixed(2)}` : 'Daily budget cap cleared'
    );
  };

  const handleSaveMonthlyCap = () => {
    const parsed = Number(monthlyCapInput);
    const next =
      monthlyCapInput.trim() && Number.isFinite(parsed) && parsed > 0
        ? parsed
        : null;
    setBudgetCapUsd(next);
    toast.success(
      next
        ? `Monthly budget cap set to $${next.toFixed(2)}`
        : 'Monthly budget cap cleared'
    );
  };

  return (
    <div className="space-y-5">
      <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="size-4 text-[var(--accent-primary)]" />
          <h2 className="text-sm font-semibold">
            Privacy Mode &amp; Context Retention
          </h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-4">
          <div className="max-w-lg space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold">
              <span>Privacy Mode (Zero Saved History)</span>
              {privacyMode && (
                <Badge className="bg-emerald-600 text-[10px] text-white">
                  Active
                </Badge>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              When enabled, threads, messages, artifacts, drafts, and Studio
              renders stay strictly in-memory for the active tab without saving
              to <code>localStorage</code> or DB persistence.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={privacyMode}
            aria-label="Toggle privacy mode"
            onClick={() => setPrivacyMode(!privacyMode)}
            className={cn(
              'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
              privacyMode
                ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
            )}
          >
            <span
              className={cn(
                'inline-block size-4 rounded-full transition-transform',
                privacyMode
                  ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                  : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
              )}
            />
          </button>
        </div>

        {activeThreadId && (messagesByThread[activeThreadId]?.length ?? 0) > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold">
                Summarize earlier messages
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                Compress older turns cleanly into a compact handoff context —
                estimated ~
                {Math.max(
                  0,
                  Math.round(
                    (messagesByThread[activeThreadId] ?? []).reduce(
                      (sum, m) => sum + Math.ceil((m.content?.length ?? 0) / 4),
                      0
                    ) * 0.65
                  )
                ).toLocaleString()}{' '}
                tokens freed.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void compressThreadContextNow(activeThreadId)}
              className="h-8 text-xs"
            >
              Summarize earlier messages
            </Button>
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="size-4 text-[var(--accent-primary)]" />
          <h2 className="text-sm font-semibold">
            Routing Policy &amp; Spend Guardrails
          </h2>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {ROUTING_POLICIES.map((policy) => {
            const active = (routingPolicy ?? 'best_quality') === policy.value;
            return (
              <button
                key={policy.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setRoutingPolicy(policy.value);
                  toast.success(`Routing policy set to ${policy.label}`);
                }}
                className={cn(
                  'flex flex-col gap-0.5 rounded-xl border p-3 text-left transition-colors',
                  active
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                )}
              >
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {policy.label}
                </span>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  {policy.description}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor="privacy-daily-cap-input"
              className="text-xs font-semibold"
            >
              Daily Spend Cap (USD)
            </label>
            <div className="flex items-center gap-1.5">
              <Input
                id="privacy-daily-cap-input"
                type="number"
                min="0"
                step="0.5"
                value={dailyCapInput}
                onChange={(e) => setDailyCapInput(e.target.value)}
                placeholder="e.g. 5"
                aria-label="Daily spend cap USD"
                className="h-8 flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleSaveDailyCap}
                className="h-8 text-xs"
              >
                Save
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="privacy-monthly-cap-input"
              className="text-xs font-semibold"
            >
              Monthly Spend Cap (USD)
            </label>
            <div className="flex items-center gap-1.5">
              <Input
                id="privacy-monthly-cap-input"
                type="number"
                min="0"
                step="1"
                value={monthlyCapInput}
                onChange={(e) => setMonthlyCapInput(e.target.value)}
                placeholder="e.g. 25"
                aria-label="Monthly spend cap USD"
                className="h-8 flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleSaveMonthlyCap}
                className="h-8 text-xs"
              >
                Save
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
        <div className="flex items-center gap-2">
          <Database className="size-4 text-[var(--accent-primary)]" />
          <h2 className="text-sm font-semibold">Data Controls</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4">
            <div>
              <div className="text-xs font-semibold">
                Export All Workspace Data
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Download a complete JSON snapshot of your threads, messages,
                workspaces, presets, artifacts, and usage history.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportAllData}
              className="w-fit gap-1.5 text-xs"
            >
              <Download className="size-3.5" />
              Export All Data (.json)
            </Button>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
            <div>
              <div className="text-xs font-semibold text-destructive">
                Delete All Data
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Permanently wipe your synced and local threads, messages, Studio
                gallery, compare votes, artifacts, and token counters.
              </p>
            </div>
            {confirmClearAll ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    clearAllWorkspaceData();
                    setConfirmClearAll(false);
                  }}
                  className="h-8 text-xs"
                >
                  Confirm Delete All Data
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfirmClearAll(false)}
                  className="h-8 text-xs"
                >
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => setConfirmClearAll(true)}
                className="w-fit gap-1.5 text-xs"
              >
                <Trash2 className="size-3.5" />
                Delete All Data
              </Button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
