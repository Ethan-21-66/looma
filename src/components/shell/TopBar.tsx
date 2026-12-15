'use client';

import { memo, Suspense, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Show,
  SignInButton,
  SignUpButton,
  UserButton,
} from '@clerk/nextjs';
import { useTheme } from 'next-themes';
import {
  BarChart3,
  Columns2,
  Copy,
  Cpu,
  Home,
  Keyboard,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  Sun,
  Video,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import {
  DEFAULT_MODEL_ID,
  getModelById,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import { cn, copyTextSafe } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useModifierKey } from '@/hooks/useModifierKey';
import { syncThemePreference, useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { ThreadMode } from '@/types/database';
import { ModelPickerPopover } from './ModelPickerPopover';

const MODE_OPTIONS: Array<{
  value: ThreadMode;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { value: 'chat', label: 'Chat', icon: MessageSquare },
  { value: 'compare', label: 'Compare', icon: Columns2 },
  { value: 'studio', label: 'Studio', icon: Video },
];

const emptySubscribe = () => () => {};

function formatContextTag(contextWindow: number): string {
  if (contextWindow >= 1_000_000) {
    return `${Math.round(contextWindow / 1_000_000)}M`;
  }
  return `${Math.round(contextWindow / 1000)}K`;
}

const ThemeToggleButton = memo(function ThemeToggleButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme !== 'light' : true;
  const label = isDark
    ? 'Switch to Warm Studio Paper (Light)'
    : 'Switch to Obsidian Studio (Dark)';

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              const nextTheme = isDark ? 'light' : 'dark';
              setTheme(nextTheme);
              syncThemePreference(nextTheme);
            }}
            aria-pressed={isDark}
            aria-label="Toggle theme"
            title={label}
            className="min-h-[44px] min-w-[44px] rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:min-h-0 sm:min-w-0 sm:size-8"
          >
            {isDark ? (
              <Sun className="size-4 transition-transform duration-200 hover:rotate-12" strokeWidth={1.75} />
            ) : (
              <Moon className="size-4 transition-transform duration-200 hover:-rotate-12" strokeWidth={1.75} />
            )}
          </Button>
        }
      />
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
});

const SessionTelemetryPopover = memo(function SessionTelemetryPopover() {
  const {
    activeModel,
    customModels,
    liveFetchedModels,
    activeThreadId,
    sessionTokens,
    sessionInputTokens,
    sessionOutputTokens,
    sessionCachedTokens,
    sessionCostUsd,
    sessionUsageByModel,
    routingLogs,
    isTourOpen,
    compressThreadContextNow,
    resetSessionUsage,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      activeThreadId: s.activeThreadId,
      sessionTokens: s.sessionTokens,
      sessionInputTokens: s.sessionInputTokens,
      sessionOutputTokens: s.sessionOutputTokens,
      sessionCachedTokens: s.sessionCachedTokens,
      sessionCostUsd: s.sessionCostUsd,
      sessionUsageByModel: s.sessionUsageByModel,
      routingLogs: s.routingLogs,
      isTourOpen: s.isTourOpen,
      compressThreadContextNow: s.compressThreadContextNow,
      resetSessionUsage: s.resetSessionUsage,
    }))
  );

  const [open, setOpen] = useState(false);

  const toFinite = (val: unknown, fallback = 0): number =>
    typeof val === 'number' && Number.isFinite(val) ? val : fallback;

  const safeSessionTokens = toFinite(sessionTokens, 0);
  const safeCostUsd = toFinite(sessionCostUsd, 0);

  const hasVisibleUsage = safeSessionTokens > 0 || safeCostUsd > 0;
  if (!hasVisibleUsage && !isTourOpen) {
    return null;
  }

  const normalizedActiveModel = resolveActiveModelId(
    activeModel || DEFAULT_MODEL_ID
  );
  const currentModel =
    getModelById(normalizedActiveModel, customModels, liveFetchedModels) ??
    getModelById(DEFAULT_MODEL_ID)!;

  const safeInputTokens = toFinite(sessionInputTokens, 0);
  const safeOutputTokens = toFinite(sessionOutputTokens, 0);
  const safeCachedTokens = toFinite(sessionCachedTokens, 0);
  const safeContextWindow = Math.max(
    4096,
    toFinite(currentModel?.contextWindow, 128_000) || 128_000
  );
  const safeModelUsageList =
    sessionUsageByModel && typeof sessionUsageByModel === 'object'
      ? Object.values(sessionUsageByModel).filter(
          (entry): entry is NonNullable<typeof entry> =>
            Boolean(entry && typeof entry.modelId === 'string')
        )
      : [];

  // Only inspect messagesByThread & threads when the popover is actually opened
  const snapshotState = open ? useWorkspaceStore.getState() : null;
  const activeThreadMessages =
    open && activeThreadId && snapshotState?.messagesByThread
      ? (snapshotState.messagesByThread[activeThreadId] ?? [])
      : [];

  const activeThreadEstimatedTokens = activeThreadMessages.reduce((acc, m) => {
    if (m?.tokenUsage) {
      const pt = Number(m.tokenUsage.promptTokens ?? 0);
      const ct = Number(m.tokenUsage.completionTokens ?? 0);
      return (
        acc +
        (Number.isFinite(pt) ? pt : 0) +
        (Number.isFinite(ct) ? ct : 0)
      );
    }
    const len = typeof m?.content === 'string' ? m.content.length : 0;
    return acc + Math.max(8, Math.ceil(len / 4));
  }, 0);

  const contextRatio = Math.min(
    100,
    Math.round((activeThreadEstimatedTokens / safeContextWindow) * 100)
  );

  const estimatedFreedTokens =
    activeThreadMessages.length <= 2
      ? 0
      : Math.max(
          0,
          Math.round(
            activeThreadMessages.slice(0, -2).reduce((sum, m) => {
              if (m.tokenUsage) {
                return (
                  sum +
                  toFinite(m.tokenUsage.promptTokens, 0) +
                  toFinite(m.tokenUsage.completionTokens, 0)
                );
              }
              return sum + Math.max(8, Math.ceil((m.content?.length ?? 0) / 4));
            }, 0) * 0.72
          )
        );

  const threadUsageBreakdown =
    open && snapshotState?.messagesByThread
      ? (() => {
          const titleById = new Map(
            (snapshotState.threads ?? []).map((t) => [t.id, t.title])
          );
          return Object.entries(snapshotState.messagesByThread)
            .map(([tId, list]) => {
              let tokens = 0;
              let cost = 0;
              for (const msg of list) {
                if (msg.tokenUsage) {
                  tokens +=
                    toFinite(msg.tokenUsage.promptTokens, 0) +
                    toFinite(msg.tokenUsage.completionTokens, 0);
                  cost += toFinite(msg.tokenUsage.estimatedCostUsd, 0);
                }
              }
              return {
                threadId: tId,
                title: titleById.get(tId) ?? 'Conversation',
                tokens,
                cost,
              };
            })
            .filter((row) => row.tokens > 0)
            .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens)
            .slice(0, 4);
        })()
      : [];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            data-tour="usage-hud"
            variant="outline"
            size="sm"
            aria-label="Inspect session tokens, cost & context window"
            title="Inspect session tokens, cost & context window"
            className="hidden h-8 items-center gap-1.5 rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)] shadow-none hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] @[760px]/topbar:inline-flex"
          />
        }
      >
        <Cpu
          className="size-3 text-[var(--accent-primary)]"
          strokeWidth={1.75}
        />
        <span>{safeSessionTokens.toLocaleString()} tok</span>
        <span aria-hidden="true" className="opacity-50">
          ·
        </span>
        <span>${safeCostUsd.toFixed(4)}</span>
      </PopoverTrigger>

      <PopoverContent className="w-88 p-3.5" align="end">
        <LocalErrorBoundary title="Usage HUD Fallback">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Session Usage &amp; Context
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetSessionUsage}
              aria-label="Reset session usage stats"
              className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)]"
            >
              <RotateCcw className="size-3" />
              Reset
            </Button>
          </div>

          <div className="mt-2.5 grid grid-cols-4 gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5 text-center text-[11px]">
            <div>
              <div className="text-[var(--text-muted)]">Input</div>
              <div className="font-mono font-semibold tabular-nums">
                {safeInputTokens.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Output</div>
              <div className="font-mono font-semibold tabular-nums">
                {safeOutputTokens.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Cached</div>
              <div className="font-mono font-semibold tabular-nums">
                {safeCachedTokens.toLocaleString()}
              </div>
            </div>
            <div>
              <div className="text-[var(--text-muted)]">Est. Cost</div>
              <div className="font-mono font-semibold tabular-nums text-[var(--accent-primary)]">
                ${safeCostUsd.toFixed(4)}
              </div>
            </div>
          </div>

          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="truncate text-[var(--text-secondary)]">
                Thread Context ({currentModel?.name ?? normalizedActiveModel})
              </span>
              <span className="shrink-0 font-mono tabular-nums text-[var(--text-primary)]">
                {activeThreadEstimatedTokens.toLocaleString()} /{' '}
                {formatContextTag(safeContextWindow)} ({contextRatio}%)
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Thread context window usage"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={contextRatio}
              className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
            >
              <div
                data-testid="thread-context-fill"
                className={cn(
                  'h-full rounded-full transition-all',
                  contextRatio > 80
                    ? 'bg-amber-500'
                    : 'bg-[var(--accent-primary)]'
                )}
                style={{
                  width:
                    contextRatio <= 0
                      ? '0%'
                      : `${Math.min(100, Math.max(4, contextRatio))}%`,
                }}
              />
            </div>
          </div>

          {safeModelUsageList.length > 0 && (
            <div className="mt-3 space-y-1 border-t border-[var(--border-hairline)] pt-2">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                By Model
              </div>
              {safeModelUsageList.map((entry) => {
                const entryIn = toFinite(entry.inputTokens, 0);
                const entryOut = toFinite(entry.outputTokens, 0);
                const entryCache = toFinite(entry.cachedTokens, 0);
                const entryCost = toFinite(entry.costUsd, 0);
                const resolvedEntryId = resolveActiveModelId(entry.modelId);
                return (
                  <div
                    key={entry.modelId}
                    className="flex items-center justify-between text-[11px]"
                  >
                    <span className="truncate font-medium">
                      {getModelById(resolvedEntryId, customModels)?.name ??
                        entry.modelId}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-muted)]">
                      {(entryIn + entryOut).toLocaleString()}
                      {entryCache > 0 ? ` (${entryCache}c)` : ''} · $
                      {entryCost.toFixed(4)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {threadUsageBreakdown.length > 0 && (
            <div className="mt-2.5 space-y-1 border-t border-[var(--border-hairline)] pt-2">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                By Thread
              </div>
              {threadUsageBreakdown.map((t) => (
                <div
                  key={t.threadId}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <span className="truncate text-[var(--text-secondary)]">
                    {t.title}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-[var(--text-muted)]">
                    {t.tokens.toLocaleString()} · ${t.cost.toFixed(4)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {(routingLogs ?? []).length > 0 && (
            <div className="mt-2.5 flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 py-1.5 text-[11px]">
              <span className="text-[var(--text-secondary)]">
                Auto-route saved ({routingLogs.length})
              </span>
              <span className="font-mono font-semibold tabular-nums text-[var(--status-live)]">
                $
                {routingLogs
                  .reduce((s, r) => s + (r.estimatedSavingsUsd ?? 0), 0)
                  .toFixed(4)}
              </span>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!activeThreadId || activeThreadMessages.length === 0}
            onClick={() =>
              activeThreadId && void compressThreadContextNow(activeThreadId)
            }
            className="mt-3 w-full justify-between gap-1.5 border-[var(--border-hairline)] text-xs"
          >
            <span className="flex items-center gap-1.5">
              <Layers className="size-3.5 text-[var(--accent-primary)]" />
              Summarize earlier messages
            </span>
            {estimatedFreedTokens > 0 && (
              <span className="font-mono text-[10px] text-[var(--status-live)]">
                frees ~{estimatedFreedTokens.toLocaleString()} tok
              </span>
            )}
          </Button>

          <Link
            href="/settings?tab=usage"
            className="mt-2 flex items-center justify-center gap-1.5 text-[11px] font-medium text-[var(--accent-text)] hover:underline"
          >
            <BarChart3 className="size-3" />
            Open Usage Dashboard
          </Link>
        </LocalErrorBoundary>
      </PopoverContent>
    </Popover>
  );
});

function TopBarImpl() {
  const router = useRouter();
  const pathname = usePathname();

  const {
    mode,
    isCanvasOpen,
    hasArtifacts,
    activeThreadId,
    privacyMode,
    connectedProvidersCount,
    demoPreviewMode,
    setDemoPreviewMode,
    setMode,
    setMobileRailOpen,
    toggleCanvas,
    setCommandPaletteOpen,
    setShortcutsModalOpen,
  } = useWorkspaceStore(
    useShallow((s) => ({
      mode: s.mode,
      isCanvasOpen: s.isCanvasOpen,
      hasArtifacts: Object.keys(s.artifactsById).length > 0,
      activeThreadId: s.activeThreadId,
      privacyMode: s.privacyMode,
      connectedProvidersCount: s.connectedProviders.length,
      demoPreviewMode: s.demoPreviewMode,
      setDemoPreviewMode: s.setDemoPreviewMode,
      setMode: s.setMode,
      setMobileRailOpen: s.setMobileRailOpen,
      toggleCanvas: s.toggleCanvas,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setShortcutsModalOpen: s.setShortcutsModalOpen,
    }))
  );

  const [shareUrl, setShareUrl] = useState('');
  const [updatingShare, setUpdatingShare] = useState(false);

  const handleToggleDemoPreview = () => {
    const next = !demoPreviewMode;
    setDemoPreviewMode(next);
    if (next) {
      toast.success('Demo Preview Mode ON', {
        description:
          'Instant simulated responses enabled for Chat, Compare, Canvas & Studio — ready for live demo.',
      });
    } else {
      toast.info('Demo Preview Mode OFF', {
        description: 'Using live connected BYOK API providers.',
      });
    }
  };

  const handleCopyShareLink = async () => {
    if (!activeThreadId || updatingShare) return;
    setUpdatingShare(true);
    try {
      const res = await fetch('/api/threads/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: activeThreadId,
          enabled: true,
          includeAttachments: false,
        }),
      });
      if (!res.ok) throw new Error('Share link unavailable for unsaved thread');
      const data = (await res.json()) as { shareToken?: string | null };
      if (data.shareToken && typeof window !== 'undefined') {
        const nextUrl = `${window.location.origin}/share?token=${encodeURIComponent(data.shareToken)}`;
        setShareUrl(nextUrl);
        await copyTextSafe(nextUrl);
        toast.success('Copied read-only Share Thread Link');
      }
    } catch {
      toast.info('Send a message first to generate a persisted Share Thread Link.');
    } finally {
      setUpdatingShare(false);
    }
  };

  const activeModeIdx = useMemo(
    () => Math.max(0, MODE_OPTIONS.findIndex((o) => o.value === mode)),
    [mode]
  );

  const handleModeChange = (nextMode: ThreadMode) => {
    setMode(nextMode);
    if (nextMode === 'studio' && pathname !== '/studio') {
      router.push('/studio');
    } else if (nextMode !== 'studio' && pathname === '/studio') {
      router.push('/workspace');
    }
  };

  const canvasTooltipLabel = hasArtifacts
    ? 'Active artifact ready in Canvas — click to toggle'
    : isCanvasOpen
      ? 'Close Living Canvas drawer'
      : 'Open Living Canvas drawer';

  const isTightViewport = useMediaQuery('(max-width: 1120px)');
  const shouldCompactModelPicker = Boolean(isCanvasOpen || isTightViewport);
  const { formatShortcut } = useModifierKey();

  return (
    <header className="@container/topbar sticky top-0 z-20 grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 px-3 backdrop-blur-md sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-4 @[900px]/topbar:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      {/* Column 1: Mobile Drawer Trigger + Model Picker */}
      <div className="flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden justify-self-start sm:gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setMobileRailOpen(true)}
                aria-label="Open navigation"
                title="Open navigation"
                className="min-h-[44px] min-w-[44px] lg:hidden"
              >
                <Menu className="size-4" strokeWidth={1.75} />
              </Button>
            }
          />
          <TooltipContent side="bottom" sideOffset={6}>
            Open navigation
          </TooltipContent>
        </Tooltip>

        {pathname === '/studio' || mode === 'studio' ? (
          <div
            data-testid="studio-engine-pill"
            className="inline-flex h-8 items-center gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-xs font-medium text-[var(--text-primary)] @[640px]/topbar:px-3"
          >
            <Video className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
            <span className="@[640px]/topbar:hidden">Studio</span>
            <span className="hidden @[640px]/topbar:inline">Studio · Kling Engine</span>
          </div>
        ) : (
          <ModelPickerPopover
            compact={shouldCompactModelPicker}
            onSwitchToStudio={() => handleModeChange('studio')}
          />
        )}
      </div>

      {/* Column 2: Segmented Mode Switcher */}
      <nav
        data-tour="mode-toggle"
        aria-label="Workspace mode"
        className="relative isolate hidden shrink-0 min-w-max grid-cols-3 justify-self-center whitespace-nowrap rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 sm:grid"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(20,20,19,0.06)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(${activeModeIdx * 100}%)` }}
        />
        {MODE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = mode === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => handleModeChange(option.value)}
              className={cn(
                'relative inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors @[640px]/topbar:gap-1.5 @[640px]/topbar:px-3 @[640px]/topbar:text-xs',
                active
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <Icon
                className={cn(
                  'size-3.5 shrink-0 transition-colors',
                  active && 'text-[var(--accent-primary)]'
                )}
                strokeWidth={1.75}
              />
              <span>{option.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Column 3: Decluttered, Optimized Action Cluster */}
      <div className="flex shrink-0 items-center gap-1.5 justify-self-end">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCommandPaletteOpen(true)}
                title={`Open command palette (${formatShortcut('K')})`}
                className="hidden h-8 gap-1.5 border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-secondary)] shadow-none hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] @[760px]/topbar:inline-flex"
              >
                <Search className="size-3.5" strokeWidth={1.75} />
                <span className="sr-only">Open command palette</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1 py-0.2 font-mono text-[10px] tabular-nums text-[var(--text-primary)]">
                  {formatShortcut('K')}
                </kbd>
              </Button>
            }
          />
          <TooltipContent side="bottom" sideOffset={6}>
            Command palette ({formatShortcut('K')})
          </TooltipContent>
        </Tooltip>

        {(demoPreviewMode || connectedProvidersCount === 0) && (
          <button
            type="button"
            aria-pressed={demoPreviewMode}
            onClick={handleToggleDemoPreview}
            title={
              demoPreviewMode
                ? 'Demo Preview active — click to switch back to live BYOK providers'
                : 'Enable instant Demo Preview Mode (works without API keys)'
            }
            className={cn(
              'hidden h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-medium transition-all duration-200 @[900px]/topbar:inline-flex',
              demoPreviewMode
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 shadow-xs dark:text-amber-300'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
            )}
          >
            <Sparkles className={cn('size-3', demoPreviewMode && 'text-amber-500')} />
            <span>{demoPreviewMode ? 'Demo: On' : 'Demo'}</span>
          </button>
        )}

        {privacyMode && (
          <Link
            href="/settings?tab=privacy"
            title="Privacy Mode active — history is not saved"
            className="hidden items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 @[960px]/topbar:inline-flex"
          >
            <ShieldAlert className="size-3" />
            <span>Privacy Mode</span>
          </Link>
        )}

        <SessionTelemetryPopover />

        <ThemeToggleButton />

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                data-tour="canvas-toggle"
                variant={isCanvasOpen ? 'secondary' : 'ghost'}
                size="sm"
                onClick={toggleCanvas}
                aria-pressed={isCanvasOpen}
                aria-label="Toggle Living Canvas"
                title={canvasTooltipLabel}
                className={cn(
                  'relative hidden h-8 gap-1.5 rounded-md px-2 transition-colors sm:inline-flex',
                  isCanvasOpen &&
                    'border border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
                )}
              >
                {isCanvasOpen ? (
                  <PanelRightClose
                    className="size-4 text-[var(--accent-primary)]"
                    strokeWidth={1.75}
                  />
                ) : (
                  <PanelRightOpen className="size-4" strokeWidth={1.75} />
                )}
                <span className="hidden text-xs @[840px]/topbar:inline">Canvas</span>
                {hasArtifacts && (
                  <span
                    aria-hidden="true"
                    className="size-1.5 rounded-full bg-[var(--accent-primary)]"
                  />
                )}
              </Button>
            }
          />
          <TooltipContent side="bottom" sideOffset={6}>
            {canvasTooltipLabel}
          </TooltipContent>
        </Tooltip>

        {/* Compact More Utilities Menu (keeps TopBar clean & uncluttered) */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="More workspace actions"
                title="More actions (Showcase, Share, Demo Mode, Shortcuts)"
                className="size-8 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <MoreHorizontal className="size-4" strokeWidth={1.75} />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-[11px]">
              Workspace Utilities
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={handleToggleDemoPreview}
              className="gap-2 text-xs"
            >
              <Sparkles className="size-3.5 text-amber-500" />
              <span className="flex-1">Demo Preview Mode</span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">
                {demoPreviewMode ? 'ON' : 'OFF'}
              </span>
            </DropdownMenuItem>
            {activeThreadId && pathname !== '/studio' && pathname !== '/settings' && (
              <DropdownMenuItem
                disabled={updatingShare}
                onClick={() => void handleCopyShareLink()}
                className="gap-2 text-xs"
              >
                {shareUrl ? (
                  <Copy className="size-3.5 text-[var(--status-live)]" />
                ) : (
                  <Share2 className="size-3.5" />
                )}
                <span>Copy Share Thread Link</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onClick={() => setShortcutsModalOpen(true)}
              className="gap-2 text-xs"
            >
              <Keyboard className="size-3.5" />
              <span className="flex-1">Keyboard Shortcuts</span>
              <kbd className="font-mono text-[10px] text-[var(--text-muted)]">?</kbd>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => router.push('/')}
              className="gap-2 text-xs"
            >
              <Home className="size-3.5" />
              <span>Looma Showcase (Home)</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Suspense
          fallback={
            <div className="h-8 w-8 animate-pulse rounded-full bg-[var(--bg-subtle)]" />
          }
        >
          <Show when="signed-out">
            <div className="flex items-center gap-1.5">
              <SignInButton
                mode="modal"
                forceRedirectUrl={
                  typeof window !== 'undefined'
                    ? `${window.location.pathname}${window.location.search}`
                    : '/workspace'
                }
              >
                <Button variant="ghost" size="sm" className="h-8 text-xs">
                  Sign in
                </Button>
              </SignInButton>
              <SignUpButton
                mode="modal"
                forceRedirectUrl={
                  typeof window !== 'undefined'
                    ? `${window.location.pathname}${window.location.search}`
                    : '/workspace'
                }
              >
                <Button
                  size="sm"
                  className="hidden h-8 bg-[var(--accent-fill-strong)] text-xs text-[var(--accent-ink)] hover:opacity-95 @[700px]/topbar:inline-flex"
                >
                  Get started
                </Button>
              </SignUpButton>
            </div>
          </Show>
          <Show when="signed-in">
            <UserButton
              appearance={{
                elements: {
                  userButtonPopoverCard:
                    'bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-md z-40',
                },
              }}
            />
          </Show>
        </Suspense>
      </div>
    </header>
  );
}

export const TopBar = memo(TopBarImpl);
