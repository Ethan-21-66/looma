'use client';

import { memo, Suspense, useMemo, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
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
  ArrowRight,
  Check,
  ChevronDown,
  Columns2,
  Cpu,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  Sun,
  Video,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  DEFAULT_MODEL_ID,
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  getModelById,
  getModelsByMode,
  RECOMMENDED_ORCHESTRATOR_MODEL_IDS,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { AIProvider, ModelDefinition } from '@/types/ai';
import type { ThreadMode } from '@/types/database';
import { LoomaMark } from './LoomaMark';

const MODE_OPTIONS: Array<{
  value: ThreadMode;
  label: string;
  icon: typeof MessageSquare;
}> = [
  { value: 'chat', label: 'Chat', icon: MessageSquare },
  { value: 'compare', label: 'Compare', icon: Columns2 },
  { value: 'studio', label: 'Studio', icon: Video },
];

const PROVIDER_GROUP_ORDER: Array<{
  key: 'auto' | AIProvider;
  label: string;
}> = [
  { key: 'auto', label: 'Intelligent Routing' },
  { key: 'gemini', label: 'Google Gemini 4 & 3.8' },
  { key: 'anthropic', label: 'Anthropic' },
  { key: 'openai', label: 'OpenAI' },
  { key: 'openrouter', label: 'OpenRouter' },
  { key: 'custom', label: 'Custom Providers' },
  { key: 'kling', label: 'Media Studio' },
];

const emptySubscribe = () => () => {};

function formatContextTag(contextWindow: number): string {
  if (contextWindow >= 1_000_000) {
    return `${Math.round(contextWindow / 1_000_000)}M`;
  }
  return `${Math.round(contextWindow / 1000)}K`;
}

function getCapabilityTags(model: ModelDefinition): string[] {
  const tags: string[] = [];
  const lower = `${model.id} ${model.badge ?? ''} ${model.description}`.toLowerCase();
  if (
    lower.includes('reason') ||
    lower.includes('deep') ||
    lower.includes('carbon') ||
    lower.includes('neon') ||
    lower.includes('opus') ||
    lower.includes('r1')
  ) {
    tags.push('Reasoning');
  }
  if (model.supportsVision && !model.isAutoRoute) {
    tags.push('Vision');
  }
  if (
    lower.includes('fast') ||
    lower.includes('flash') ||
    lower.includes('hydrogen') ||
    lower.includes('mini') ||
    lower.includes('lite')
  ) {
    tags.push('Fast');
  }
  return tags.slice(0, 3);
}

function ThemeToggleButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme !== 'light' : true;

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label="Toggle theme"
      title={
        isDark
          ? 'Switch to Warm Studio Paper (Light)'
          : 'Switch to Obsidian Studio (Dark)'
      }
      className="size-8 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
    >
      {isDark ? (
        <Sun className="size-4" strokeWidth={1.75} />
      ) : (
        <Moon className="size-4" strokeWidth={1.75} />
      )}
    </Button>
  );
}

function TopBarImpl() {
  const router = useRouter();
  const pathname = usePathname();
  const [modelSearch, setModelSearch] = useState('');
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);

  const {
    activeModel,
    orchestratorModel,
    compareModels,
    customModels,
    liveFetchedModels,
    connectedProviders,
    mode,
    isCanvasOpen,
    artifactsById,
    activeThreadId,
    messagesByThread,
    sessionTokens,
    sessionInputTokens,
    sessionOutputTokens,
    sessionCostUsd,
    sessionUsageByModel,
    switchModelWithHandoff,
    setOrchestratorModel,
    compressThreadContextNow,
    resetSessionUsage,
    toggleCompareModel,
    setMode,
    setMobileRailOpen,
    toggleCanvas,
    setCommandPaletteOpen,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      orchestratorModel: s.orchestratorModel,
      compareModels: s.compareModels,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      connectedProviders: s.connectedProviders,
      mode: s.mode,
      isCanvasOpen: s.isCanvasOpen,
      artifactsById: s.artifactsById,
      activeThreadId: s.activeThreadId,
      messagesByThread: s.messagesByThread,
      sessionTokens: s.sessionTokens,
      sessionInputTokens: s.sessionInputTokens,
      sessionOutputTokens: s.sessionOutputTokens,
      sessionCostUsd: s.sessionCostUsd,
      sessionUsageByModel: s.sessionUsageByModel,
      switchModelWithHandoff: s.switchModelWithHandoff,
      setOrchestratorModel: s.setOrchestratorModel,
      compressThreadContextNow: s.compressThreadContextNow,
      resetSessionUsage: s.resetSessionUsage,
      toggleCompareModel: s.toggleCompareModel,
      setMode: s.setMode,
      setMobileRailOpen: s.setMobileRailOpen,
      toggleCanvas: s.toggleCanvas,
      setCommandPaletteOpen: s.setCommandPaletteOpen,
    }))
  );

  const allChatModels = useMemo(
    () => getModelsByMode('chat', customModels, liveFetchedModels),
    [customModels, liveFetchedModels]
  );
  const allSelectableModels = useMemo(
    () => [
      ...allChatModels,
      ...getModelsByMode('studio', customModels, liveFetchedModels),
    ],
    [allChatModels, customModels, liveFetchedModels]
  );
  const compareEligibleModels = useMemo(
    () => allChatModels.filter((m) => !m.isAutoRoute),
    [allChatModels]
  );

  const normalizedActiveModel = resolveActiveModelId(
    activeModel || DEFAULT_MODEL_ID
  );
  const currentModel =
    getModelById(normalizedActiveModel, customModels, liveFetchedModels) ??
    getModelById(DEFAULT_MODEL_ID)!;
  const resolvedOrchestratorId = resolveActiveModelId(
    orchestratorModel || DEFAULT_ORCHESTRATOR_MODEL_ID
  );
  const currentOrchestratorDef = getModelById(
    resolvedOrchestratorId,
    customModels,
    liveFetchedModels
  );

  const toFinite = (val: unknown, fallback = 0): number =>
    typeof val === 'number' && Number.isFinite(val) ? val : fallback;

  const safeSessionTokens = toFinite(sessionTokens, 0);
  const safeInputTokens = toFinite(sessionInputTokens, 0);
  const safeOutputTokens = toFinite(sessionOutputTokens, 0);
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

  const groupedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const filtered = allSelectableModels.filter(
      (m) =>
        !q ||
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.customProviderName?.toLowerCase().includes(q) ?? false)
    );

    const groups = new Map<string, ModelDefinition[]>();
    for (const model of filtered) {
      const groupKey = model.isAutoRoute ? 'auto' : model.provider;
      const list = groups.get(groupKey) ?? [];
      list.push(model);
      groups.set(groupKey, list);
    }

    return PROVIDER_GROUP_ORDER.map((g) => ({
      ...g,
      models: groups.get(g.key) ?? [],
    })).filter((g) => g.models.length > 0);
  }, [allSelectableModels, modelSearch]);

  const activeThreadMessages = useMemo(
    () =>
      activeThreadId && messagesByThread
        ? (messagesByThread[activeThreadId] ?? [])
        : [],
    [activeThreadId, messagesByThread]
  );
  const activeThreadEstimatedTokens = useMemo(() => {
    const sum = activeThreadMessages.reduce((acc, m) => {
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
    return sum;
  }, [activeThreadMessages]);

  const contextRatio = Math.min(
    100,
    Math.round((activeThreadEstimatedTokens / safeContextWindow) * 100)
  );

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
      router.push('/');
    }
  };

  const isProviderConnected = (provider: AIProvider): boolean => {
    if (provider === 'custom') {
      return customModels.length > 0;
    }
    return connectedProviders.includes(provider);
  };

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/96 px-3 sm:px-4">
      {/* Left: Mobile Drawer Trigger + Precision Model Constellation Trigger */}
      <div className="flex min-w-0 items-center gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setMobileRailOpen(true)}
          aria-label="Open navigation"
          className="lg:hidden"
        >
          <Menu className="size-4" strokeWidth={1.75} />
        </Button>

        {mode === 'compare' ? (
          <Popover open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
            <PopoverTrigger
              render={
                <Button
                  data-tour="model-picker"
                  variant="outline"
                  size="sm"
                  aria-label="Select compare models"
                  className="h-8 gap-2 rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-3 font-medium text-[var(--text-primary)] shadow-none hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                />
              }
            >
              <Columns2
                className="size-3.5 text-[var(--accent-primary)]"
                strokeWidth={1.75}
              />
              <span className="max-w-[160px] truncate text-xs sm:max-w-[220px]">
                Arena · {compareModels.length} models
              </span>
              <ChevronDown className="size-3.5 text-[var(--text-muted)]" />
            </PopoverTrigger>

            <PopoverContent className="z-50 w-80 p-0" align="start">
              <div className="border-b border-[var(--border-hairline)] px-3 py-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Split Arena Lineup</span>
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    {compareModels.length}/3
                  </span>
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto p-1">
                {compareEligibleModels.map((model) => {
                  const selected = compareModels.includes(model.id);
                  const connected = isProviderConnected(model.provider);
                  return (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => toggleCompareModel(model.id)}
                      className={cn(
                        'flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                        selected
                          ? 'bg-[var(--bg-subtle)]'
                          : 'hover:bg-[var(--bg-subtle)]/60'
                      )}
                    >
                      <Image
                        src={model.iconPath}
                        alt={model.provider}
                        width={16}
                        height={16}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {model.name}
                          </span>
                          <span
                            className="size-1.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: connected
                                ? 'var(--status-live)'
                                : 'var(--text-muted)',
                            }}
                          />
                        </div>
                        <span className="line-clamp-1 text-[11px] text-[var(--text-muted)]">
                          {model.description}
                        </span>
                      </div>
                      {selected && (
                        <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--accent-primary)]" />
                      )}
                    </button>
                  );
                })}
              </div>
            </PopoverContent>
          </Popover>
        ) : (
          <Popover open={modelPopoverOpen} onOpenChange={setModelPopoverOpen}>
            <PopoverTrigger
              render={
                <Button
                  data-tour="model-picker"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-3 font-medium text-[var(--text-primary)] shadow-none hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                />
              }
            >
              {currentModel.isAutoRoute ? (
                <LoomaMark className="size-3.5 text-[var(--text-primary)]" />
              ) : (
                <Image
                  src={currentModel.iconPath}
                  alt={currentModel.provider}
                  width={15}
                  height={15}
                  className="shrink-0"
                />
              )}
              <span className="max-w-[140px] truncate text-xs sm:max-w-[200px]">
                {currentModel.name}
              </span>
              <span className="hidden rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)] sm:inline-flex">
                {currentModel.isAutoRoute
                  ? 'AUTO'
                  : formatContextTag(safeContextWindow)}
              </span>
              <ChevronDown className="size-3.5 text-[var(--text-muted)]" />
            </PopoverTrigger>

            <PopoverContent className="z-50 w-[356px] p-0" align="start">
              <div className="border-b border-[var(--border-hairline)] p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <Input
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder="Search models, capabilities, or providers..."
                    className="h-8 border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-8 text-xs shadow-none"
                  />
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto p-1.5">
                {groupedModels.map((group, groupIdx) => (
                  <div
                    key={group.key}
                    className={cn(
                      groupIdx > 0 &&
                        'mt-1.5 border-t border-[var(--border-hairline)] pt-1.5'
                    )}
                  >
                    <div className="flex items-center justify-between px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      <span>{group.label}</span>
                      {group.key !== 'auto' && group.key !== 'kling' && (
                        <span className="inline-flex items-center gap-1 font-normal normal-case">
                          <span
                            className="size-1.5 rounded-full"
                            style={{
                              backgroundColor: isProviderConnected(group.key)
                                ? 'var(--status-live)'
                                : 'var(--text-muted)',
                            }}
                          />
                          {isProviderConnected(group.key)
                            ? 'Live'
                            : 'Fallback ready'}
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      {group.models.map((model) => {
                        const selected = model.id === currentModel.id;
                        const caps = getCapabilityTags(model);
                        return (
                          <button
                            key={model.id}
                            type="button"
                            onClick={() => {
                              void switchModelWithHandoff(model.id);
                              if (
                                model.modes.includes('studio') &&
                                !model.modes.includes('chat')
                              ) {
                                handleModeChange('studio');
                              }
                              setModelPopoverOpen(false);
                            }}
                            className={cn(
                              'flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left transition-colors',
                              selected
                                ? 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
                                : 'border border-transparent hover:bg-[var(--bg-subtle)]/65'
                            )}
                          >
                            {model.isAutoRoute ? (
                              <LoomaMark className="mt-0.5 size-4 text-[var(--text-primary)]" />
                            ) : (
                              <Image
                                src={model.iconPath}
                                alt={model.provider}
                                width={16}
                                height={16}
                                className="mt-0.5 shrink-0"
                              />
                            )}
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {model.name}
                                </span>
                                {caps.map((cap) => (
                                  <span
                                    key={cap}
                                    className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.2 font-mono text-[9px] text-[var(--text-secondary)]"
                                  >
                                    {cap}
                                  </span>
                                ))}
                              </div>
                              <span className="line-clamp-1 text-[11px] text-[var(--text-muted)]">
                                {model.description}
                              </span>
                            </div>
                            <span className="mt-0.5 shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                              {model.isAutoRoute
                                ? 'SMART'
                                : formatContextTag(model.contextWindow)}
                            </span>
                            {selected && (
                              <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--accent-primary)]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-1.5">
                <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1">
                  <Link
                    href="/settings#orchestrator"
                    onClick={() => setModelPopoverOpen(false)}
                    className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    title="Configure Orchestration Layer Model"
                  >
                    <Cpu className="size-3 shrink-0 text-[var(--accent-primary)]" />
                    <span className="truncate font-medium">
                      Orchestrator:{' '}
                      <span className="text-[var(--text-primary)]">
                        {currentOrchestratorDef?.name ?? resolvedOrchestratorId}
                      </span>
                    </span>
                  </Link>
                  <select
                    aria-label="Orchestration Layer Model"
                    value={resolvedOrchestratorId}
                    onChange={(e) => setOrchestratorModel(e.target.value)}
                    className="h-6 max-w-[140px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 text-[10px] font-medium text-[var(--text-primary)]"
                  >
                    {RECOMMENDED_ORCHESTRATOR_MODEL_IDS.map((recId) => {
                      const def = getModelById(recId);
                      return (
                        <option key={recId} value={recId}>
                          {def?.name ?? recId}
                        </option>
                      );
                    })}
                    {!RECOMMENDED_ORCHESTRATOR_MODEL_IDS.includes(
                      resolvedOrchestratorId as (typeof RECOMMENDED_ORCHESTRATOR_MODEL_IDS)[number]
                    ) && (
                      <option value={resolvedOrchestratorId}>
                        {currentOrchestratorDef?.name ?? resolvedOrchestratorId}
                      </option>
                    )}
                  </select>
                </div>
                <Link
                  href="/settings#custom-models"
                  onClick={() => setModelPopoverOpen(false)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
                >
                  <span className="flex items-center gap-1.5">
                    <Plus className="size-3.5" />
                    <span>Add Custom Model / API Key</span>
                  </span>
                  <ArrowRight className="size-3.5" />
                </Link>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {/* Center: Segmented Mode Switcher with Sliding Active Surface */}
      <nav
        data-tour="mode-toggle"
        aria-label="Workspace mode"
        className="relative hidden grid-cols-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 sm:grid"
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
              onClick={() => handleModeChange(option.value)}
              className={cn(
                'relative z-10 inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
                active
                  ? 'text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              <Icon
                className={cn(
                  'size-3.5',
                  active && 'text-[var(--accent-primary)]'
                )}
                strokeWidth={1.75}
              />
              <span>{option.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Command Palette, Telemetry Pill, Theme, Canvas & Auth */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette"
          className="hidden h-8 gap-2 border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--text-secondary)] shadow-none hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] md:inline-flex"
        >
          <Search className="size-3.5" strokeWidth={1.75} />
          <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.2 font-mono text-[10px] tabular-nums text-[var(--text-primary)]">
            ⌘K
          </kbd>
        </Button>

        {/* Interactive Session Telemetry Pill */}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                data-tour="usage-hud"
                variant="outline"
                size="sm"
                title="Inspect session tokens, cost & context window"
                className="hidden h-8 items-center gap-1.5 rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)] shadow-none hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] md:inline-flex"
              />
            }
          >
            <Cpu
              className="size-3 text-[var(--accent-primary)]"
              strokeWidth={1.75}
            />
            <span>{safeSessionTokens.toLocaleString()} tok</span>
            <span className="opacity-40">·</span>
            <span>${safeCostUsd.toFixed(4)}</span>
          </PopoverTrigger>

          <PopoverContent className="z-50 w-80 p-3.5" align="end">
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
                  className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)]"
                >
                  <RotateCcw className="size-3" />
                  Reset
                </Button>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-2.5 text-center text-[11px]">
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
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      contextRatio > 80
                        ? 'bg-amber-500'
                        : 'bg-[var(--accent-primary)]'
                    )}
                    style={{ width: `${Math.max(4, contextRatio)}%` }}
                  />
                </div>
              </div>

              {safeModelUsageList.length > 0 && (
                <div className="mt-3 space-y-1 border-t border-[var(--border-hairline)] pt-2">
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    By Model
                  </div>
                  {safeModelUsageList.map((entry) => {
                    const entryIn = toFinite(entry.inputTokens, 0);
                    const entryOut = toFinite(entry.outputTokens, 0);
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
                          {(entryIn + entryOut).toLocaleString()} · $
                          {entryCost.toFixed(4)}
                        </span>
                      </div>
                    );
                  })}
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
                className="mt-3 w-full gap-1.5 border-[var(--border-hairline)] text-xs"
              >
                <Layers className="size-3.5 text-[var(--accent-primary)]" />
                Compress Context Ledger
              </Button>
            </LocalErrorBoundary>
          </PopoverContent>
        </Popover>

        <ThemeToggleButton />

        <Button
          data-tour="canvas-toggle"
          variant={isCanvasOpen ? 'secondary' : 'ghost'}
          size="sm"
          onClick={toggleCanvas}
          aria-label="Toggle Living Canvas"
          className={cn(
            'relative h-8 gap-1.5 rounded-md px-2',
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
          <span className="hidden text-xs lg:inline">Canvas</span>
          {hasArtifacts && (
            <span
              aria-label="Active Canvas artifact"
              className="size-1.5 rounded-full bg-[var(--accent-primary)]"
            />
          )}
        </Button>

        <Suspense
          fallback={
            <div className="h-8 w-16 animate-pulse rounded-md bg-[var(--bg-subtle)]" />
          }
        >
          <Show when="signed-out">
            <div className="flex items-center gap-1.5">
              <SignInButton mode="modal">
                <Button variant="ghost" size="sm" className="h-8 text-xs">
                  Sign in
                </Button>
              </SignInButton>
              <SignUpButton mode="modal">
                <Button
                  size="sm"
                  className="hidden h-8 bg-[var(--accent-primary)] text-xs text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)] sm:inline-flex"
                >
                  Get started
                </Button>
              </SignUpButton>
            </div>
          </Show>
          <Show when="signed-in">
            <UserButton />
          </Show>
        </Suspense>
      </div>
    </header>
  );
}

export const TopBar = memo(TopBarImpl);
