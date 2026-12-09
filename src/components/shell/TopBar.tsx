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
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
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

function ThemeToggleButton() {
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
            className="min-h-[44px] min-w-[44px] rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] sm:min-h-0 sm:min-w-0 sm:size-8"
          >
            {isDark ? (
              <Sun className="size-4" strokeWidth={1.75} />
            ) : (
              <Moon className="size-4" strokeWidth={1.75} />
            )}
          </Button>
        }
      />
      <TooltipContent side="bottom" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

function TopBarImpl() {
  const router = useRouter();
  const pathname = usePathname();

  const {
    activeModel,
    customModels,
    liveFetchedModels,
    mode,
    isCanvasOpen,
    artifactsById,
    activeThreadId,
    threads,
    messagesByThread,
    sessionTokens,
    sessionInputTokens,
    sessionOutputTokens,
    sessionCachedTokens,
    sessionCostUsd,
    sessionUsageByModel,
    routingLogs,
    privacyMode,
    connectedProviders,
    demoPreviewMode,
    setDemoPreviewMode,
    compressThreadContextNow,
    resetSessionUsage,
    setMode,
    setMobileRailOpen,
    toggleCanvas,
    setCommandPaletteOpen,
    setShortcutsModalOpen,
    isTourOpen,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      mode: s.mode,
      isCanvasOpen: s.isCanvasOpen,
      artifactsById: s.artifactsById,
      activeThreadId: s.activeThreadId,
      threads: s.threads,
      messagesByThread: s.messagesByThread,
      sessionTokens: s.sessionTokens,
      sessionInputTokens: s.sessionInputTokens,
      sessionOutputTokens: s.sessionOutputTokens,
      sessionCachedTokens: s.sessionCachedTokens,
      sessionCostUsd: s.sessionCostUsd,
      sessionUsageByModel: s.sessionUsageByModel,
      routingLogs: s.routingLogs,
      privacyMode: s.privacyMode,
      connectedProviders: s.connectedProviders,
      demoPreviewMode: s.demoPreviewMode,
      setDemoPreviewMode: s.setDemoPreviewMode,
      compressThreadContextNow: s.compressThreadContextNow,
      resetSessionUsage: s.resetSessionUsage,
      setMode: s.setMode,
      setMobileRailOpen: s.setMobileRailOpen,
      toggleCanvas: s.toggleCanvas,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
      setShortcutsModalOpen: s.setShortcutsModalOpen,
      isTourOpen: s.isTourOpen,
    }))
  );

  const [shareState, setShareState] = useState<{
    threadId: string | null;
    enabled: boolean;
    includeAttachments: boolean;
    url: string;
  }>({
    threadId: null,
    enabled: false,
    includeAttachments: false,
    url: '',
  });
  const [updatingShare, setUpdatingShare] = useState(false);

  const shareEnabled =
    shareState.threadId === activeThreadId ? shareState.enabled : false;
  const shareIncludeAttachments =
    shareState.threadId === activeThreadId
      ? shareState.includeAttachments
      : false;
  const shareUrl =
    shareState.threadId === activeThreadId ? shareState.url : '';

  const handleToggleShare = async (nextEnabled: boolean, includeAtt: boolean) => {
    if (!activeThreadId) return;
    setUpdatingShare(true);
    try {
      const res = await fetch('/api/threads/share', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: activeThreadId,
          enabled: nextEnabled,
          includeAttachments: includeAtt,
        }),
      });
      if (!res.ok) throw new Error('Share link unavailable for unsaved thread');
      const data = (await res.json()) as { shareToken?: string | null };
      const nextUrl =
        nextEnabled && data.shareToken && typeof window !== 'undefined'
          ? `${window.location.origin}/share?token=${encodeURIComponent(data.shareToken)}`
          : '';
      setShareState({
        threadId: activeThreadId,
        enabled: nextEnabled,
        includeAttachments: includeAtt,
        url: nextUrl,
      });
    } catch {
      toast.info('Send a message first to generate a persisted Share Thread Link.');
    } finally {
      setUpdatingShare(false);
    }
  };

  const normalizedActiveModel = resolveActiveModelId(
    activeModel || DEFAULT_MODEL_ID
  );
  const currentModel =
    getModelById(normalizedActiveModel, customModels, liveFetchedModels) ??
    getModelById(DEFAULT_MODEL_ID)!;

  const toFinite = (val: unknown, fallback = 0): number =>
    typeof val === 'number' && Number.isFinite(val) ? val : fallback;

  const safeSessionTokens = toFinite(sessionTokens, 0);
  const safeInputTokens = toFinite(sessionInputTokens, 0);
  const safeOutputTokens = toFinite(sessionOutputTokens, 0);
  const safeCachedTokens = toFinite(sessionCachedTokens, 0);
  const safeCostUsd = toFinite(sessionCostUsd, 0);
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

  const activeThreadMessages = useMemo(
    () =>
      activeThreadId && messagesByThread
        ? (messagesByThread[activeThreadId] ?? [])
        : [],
    [activeThreadId, messagesByThread]
  );
  const activeThreadEstimatedTokens = useMemo(() => {
    return activeThreadMessages.reduce((acc, m) => {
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
  }, [activeThreadMessages]);

  const contextRatio = Math.min(
    100,
    Math.round((activeThreadEstimatedTokens / safeContextWindow) * 100)
  );
  const hasVisibleUsage =
    safeSessionTokens > 0 || safeCostUsd > 0 || activeThreadEstimatedTokens > 0;

  const estimatedFreedTokens = useMemo(() => {
    if (activeThreadMessages.length <= 2) return 0;
    const earlierTokens = activeThreadMessages.slice(0, -2).reduce((sum, m) => {
      if (m.tokenUsage) {
        return (
          sum +
          toFinite(m.tokenUsage.promptTokens, 0) +
          toFinite(m.tokenUsage.completionTokens, 0)
        );
      }
      return sum + Math.max(8, Math.ceil((m.content?.length ?? 0) / 4));
    }, 0);
    return Math.max(0, Math.round(earlierTokens * 0.72));
  }, [activeThreadMessages]);

  const threadUsageBreakdown = useMemo(() => {
    if (!messagesByThread) return [];
    const titleById = new Map((threads ?? []).map((t) => [t.id, t.title]));
    return Object.entries(messagesByThread)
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
  }, [messagesByThread, threads]);

  const hasArtifacts = Object.keys(artifactsById).length > 0;
  const activeModeIdx = Math.max(
    0,
    MODE_OPTIONS.findIndex((o) => o.value === mode)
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

  return (
    <header className="@container/topbar sticky top-0 z-20 grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-4 @[900px]/topbar:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      {/* Column 1 (Fixed flex track): Mobile Drawer Trigger + Model Picker */}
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

      {/* Column 2 (Centered slot): Segmented Mode Switcher never collides */}
      <nav
        data-tour="mode-toggle"
        aria-label="Workspace mode"
        className="relative isolate hidden shrink-0 min-w-max grid-cols-3 justify-self-center whitespace-nowrap rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 sm:grid"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(20,20,19,0.06)] transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)]"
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
                'relative inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors @[520px]/topbar:px-2 @[640px]/topbar:gap-1.5 @[640px]/topbar:px-3 @[640px]/topbar:text-xs',
                active
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <Icon
                className={cn(
                  'size-3.5 shrink-0',
                  active && 'text-[var(--accent-primary)]'
                )}
                strokeWidth={1.75}
              />
              <span>{option.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Column 3 (Fixed right slot): Showcase, Command Palette, Telemetry Pill, Theme, Canvas & Auth */}
      <div className="flex shrink-0 items-center gap-1 justify-self-end @[640px]/topbar:gap-2">
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                href="/"
                aria-label="Showcase"
                title="Looma Showcase (Home)"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-transparent px-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                <Home className="size-3.5 shrink-0" strokeWidth={1.75} />
                <span className="hidden @[960px]/topbar:inline">Showcase</span>
              </Link>
            }
          />
          <TooltipContent side="bottom" sideOffset={6}>
            Looma Showcase (Home)
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCommandPaletteOpen(true)}
                title="Open command palette (⌘K)"
                className="hidden h-8 gap-2 border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] shadow-none hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] @[820px]/topbar:inline-flex"
              >
                <Search className="size-3.5" strokeWidth={1.75} />
                <span className="sr-only">Open command palette</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-[var(--text-primary)]">
                  ⌘K
                </kbd>
              </Button>
            }
          />
          <TooltipContent side="bottom" sideOffset={6}>
            Open command palette (⌘K)
          </TooltipContent>
        </Tooltip>

        {connectedProviders.length === 0 && (
          <button
            type="button"
            aria-pressed={demoPreviewMode}
            onClick={() => setDemoPreviewMode(!demoPreviewMode)}
            title="Zero API keys configured — toggle optional Demo Preview Mode"
            className={cn(
              'hidden items-center gap-1 whitespace-nowrap rounded-full border px-2 py-1 text-[11px] font-medium transition-colors @[1160px]/topbar:inline-flex',
              demoPreviewMode
                ? 'border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            )}
          >
            <Sparkles className="size-3" />
            <span>{demoPreviewMode ? 'Demo Preview: On' : 'Demo Preview'}</span>
          </button>
        )}

        {activeThreadId && pathname !== '/studio' && pathname !== '/settings' && (
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Share thread link"
                  title="Share Thread Link"
                  className="hidden size-8 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] sm:inline-flex"
                >
                  <Share2 className="size-3.5" />
                </Button>
              }
            />
            <PopoverContent align="end" className="w-72 border border-[var(--border-strong)] bg-[var(--bg-surface)] opacity-100 p-3 text-xs shadow-md">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Share Thread Link</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={shareEnabled}
                    aria-label="Toggle public share link"
                    disabled={updatingShare}
                    onClick={() =>
                      void handleToggleShare(!shareEnabled, shareIncludeAttachments)
                    }
                    className={cn(
                      'relative inline-flex h-6 w-10 cursor-pointer items-center rounded-full border transition-colors',
                      shareEnabled
                        ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                        : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
                    )}
                  >
                    <span
                      className={cn(
                        'inline-block size-3.5 rounded-full transition-transform',
                        shareEnabled
                          ? 'translate-x-5 bg-[var(--accent-ink)]'
                          : 'translate-x-1 bg-[#141312] dark:bg-[#F3F2EE]'
                      )}
                    />
                  </button>
                </div>
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={shareIncludeAttachments}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setShareState((prev) => ({
                        threadId: activeThreadId ?? null,
                        enabled:
                          prev.threadId === activeThreadId ? prev.enabled : false,
                        includeAttachments: next,
                        url:
                          prev.threadId === activeThreadId ? prev.url : '',
                      }));
                      if (shareEnabled) {
                        void handleToggleShare(true, next);
                      }
                    }}
                  />
                  <span>Include file attachment metadata</span>
                </label>
                {shareEnabled && shareUrl && (
                  <div className="flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1.5">
                    <span className="min-w-0 flex-1 truncate font-mono text-[10px]">
                      {shareUrl}
                    </span>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Copy share link"
                      onClick={() => {
                        void navigator.clipboard.writeText(shareUrl);
                        toast.success('Copied read-only Share Thread Link');
                      }}
                    >
                      <Copy className="size-3" />
                    </Button>
                  </div>
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}

        {privacyMode && (
          <Link
            href="/settings?tab=privacy"
            title="Privacy Mode active — history is not saved"
            className="hidden items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 @[880px]/topbar:inline-flex"
          >
            <ShieldAlert className="size-3" />
            <span>Privacy Mode</span>
          </Link>
        )}

        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setShortcutsModalOpen(true)}
                aria-label="Keyboard shortcuts"
                title="Keyboard shortcuts (?)"
                className="hidden size-8 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)] @[880px]/topbar:inline-flex"
              >
                <Keyboard className="size-3.5" />
              </Button>
            }
          />
          <TooltipContent side="bottom" sideOffset={6}>
            Keyboard Shortcuts (?)
          </TooltipContent>
        </Tooltip>

        {/* Interactive Session Telemetry Pill — hidden until actual usage (or while FeatureTour highlights it) */}
        {(hasVisibleUsage || isTourOpen) && (
        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                data-tour="usage-hud"
                variant="outline"
                size="sm"
                aria-label="Inspect session tokens, cost & context window"
                title="Inspect session tokens, cost & context window"
                className="hidden h-8 items-center gap-1.5 rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)] shadow-none hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] @[720px]/topbar:inline-flex"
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
                  Session Usage & Context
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
        )}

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
                  'relative hidden h-8 gap-1.5 rounded-md px-2 sm:inline-flex',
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
                <span className="hidden text-xs @[780px]/topbar:inline">Canvas</span>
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

        <Suspense
          fallback={
            <div className="h-8 w-16 animate-pulse rounded-md bg-[var(--bg-subtle)]" />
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
