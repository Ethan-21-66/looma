'use client';

import { memo, useMemo, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Columns2,
  Cpu,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Star,
  WifiOff,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import {
  DEFAULT_MODEL_ID,
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  getModelById,
  getModelsByMode,
  getRelativePriceTier,
  matchesProviderFilter,
  PROVIDER_FILTER_CHIPS,
  type ProviderFilterKey,
  RECOMMENDED_ORCHESTRATOR_MODEL_IDS,
  resolveActiveModelId,
  resolveModelAvailabilityStatus,
} from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type {
  AIProvider,
  ModelDefinition,
  ProviderAvailabilityStatus,
  RoutingPolicy,
} from '@/types/ai';
import { LoomaMark } from './LoomaMark';

const ROUTING_POLICY_OPTIONS: Array<{
  value: RoutingPolicy;
  label: string;
}> = [
  { value: 'best_quality', label: 'Best Quality' },
  { value: 'fastest', label: 'Fastest' },
  { value: 'cheapest', label: 'Cheapest' },
  { value: 'privacy_first', label: 'Privacy-First' },
];

const PROVIDER_GROUP_ORDER: Array<{
  key: 'auto' | AIProvider;
  label: string;
}> = [
  { key: 'auto', label: 'Routing' },
  { key: 'gemini', label: 'Google Gemini 4 & 3.5' },
  { key: 'groq', label: 'Groq' },
  { key: 'cohere', label: 'Cohere' },
  { key: 'openrouter', label: 'OpenRouter' },
  { key: 'mistral', label: 'Mistral' },
  { key: 'anthropic', label: 'Anthropic' },
  { key: 'openai', label: 'OpenAI' },
  { key: 'custom', label: 'Local & Custom' },
  { key: 'kling', label: 'Media Studio' },
];

function formatCompactContext(contextWindow: number): string {
  if (contextWindow >= 1_000_000) {
    return `${Math.round(contextWindow / 1_000_000)}M`;
  }
  return `${Math.round(contextWindow / 1000)}K`;
}

function isFastModel(model: ModelDefinition): boolean {
  if (model.isAutoRoute) return false;
  const lower = `${model.id} ${model.badge ?? ''}`.toLowerCase();
  return (
    lower.includes('flash') ||
    lower.includes('luna') ||
    lower.includes('haiku') ||
    lower.includes('hydrogen') ||
    lower.includes('fast') ||
    lower.includes('mini')
  );
}

const subscribeOnlineStatus = (callback: () => void) => {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
};

function ProviderStatusBadge({
  status,
}: {
  status: ProviderAvailabilityStatus;
}) {
  if (status === 'available') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-medium text-[var(--status-live)]">
        <span className="size-1.5 rounded-full bg-[var(--status-live)]" />
        <span>Available</span>
      </span>
    );
  }
  if (status === 'offline') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)]">
        <WifiOff className="size-2.5" />
        <span>Offline</span>
      </span>
    );
  }
  if (status === 'rate_limited') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-600 dark:text-amber-400">
        <AlertCircle className="size-2.5" />
        <span>Rate-Limited</span>
      </span>
    );
  }
  if (status === 'invalid_key') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] text-red-600 dark:text-red-400">
        <ShieldAlert className="size-2.5" />
        <span>Invalid Key</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)]">
      <KeyRound className="size-2.5" />
      <span>Missing Key</span>
    </span>
  );
}

function ModelPickerPopoverImpl({
  onSwitchToStudio,
  compact = false,
}: {
  onSwitchToStudio: () => void;
  compact?: boolean;
}) {
  const [modelSearch, setModelSearch] = useState('');
  const [providerFilter, setProviderFilter] =
    useState<ProviderFilterKey>('all');
  const [showRoutingLog, setShowRoutingLog] = useState(false);
  const [modelPopoverOpen, setModelPopoverOpen] = useState(false);
  const [fetchingLive, setFetchingLive] = useState(false);
  const [statusNowMs, setStatusNowMs] = useState<number>(() => Date.now());

  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
    () => true
  );

  const {
    activeModel,
    orchestratorModel,
    compareModels,
    customModels,
    liveFetchedModels,
    providerStatuses,
    connectedProviders,
    demoPreviewMode,
    favoriteModels,
    recentModels,
    rateLimitedUntilByProvider,
    routingPolicy,
    routingLogs,
    savedCompareLineups,
    mode,
    switchModelWithHandoff,
    fetchLiveModels,
    setOrchestratorModel,
    setRoutingPolicy,
    clearRoutingLogs,
    toggleFavoriteModel,
    toggleCompareModel,
    applyCompareLineup,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      orchestratorModel: s.orchestratorModel,
      compareModels: s.compareModels,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      providerStatuses: s.providerStatuses,
      connectedProviders: s.connectedProviders,
      demoPreviewMode: s.demoPreviewMode,
      favoriteModels: s.favoriteModels,
      recentModels: s.recentModels,
      rateLimitedUntilByProvider: s.rateLimitedUntilByProvider,
      routingPolicy: s.routingPolicy,
      routingLogs: s.routingLogs,
      savedCompareLineups: s.savedCompareLineups,
      mode: s.mode,
      switchModelWithHandoff: s.switchModelWithHandoff,
      fetchLiveModels: s.fetchLiveModels,
      setOrchestratorModel: s.setOrchestratorModel,
      setRoutingPolicy: s.setRoutingPolicy,
      clearRoutingLogs: s.clearRoutingLogs,
      toggleFavoriteModel: s.toggleFavoriteModel,
      toggleCompareModel: s.toggleCompareModel,
      applyCompareLineup: s.applyCompareLineup,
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

  const getProviderStatus = (provider: AIProvider): ProviderAvailabilityStatus => {
    if (!isOnline) return 'offline';
    const limitedUntil = rateLimitedUntilByProvider?.[provider] ?? 0;
    if (limitedUntil > statusNowMs) return 'rate_limited';
    if (provider === 'custom') {
      return customModels.length > 0 ? 'available' : 'missing_key';
    }
    const summary = providerStatuses?.[provider];
    if (summary) return summary.status;
    return connectedProviders.includes(provider) ? 'available' : 'missing_key';
  };

  const getModelAvailability = (model: ModelDefinition) =>
    resolveModelAvailabilityStatus({
      model,
      isOnline,
      connectedProviders,
      providerStatuses,
      rateLimitedUntilByProvider,
      liveFetchedModels,
      customModels,
      nowMs: statusNowMs,
    });

  const handleRefreshLive = async () => {
    setFetchingLive(true);
    try {
      await fetchLiveModels(true);
    } finally {
      setFetchingLive(false);
    }
  };

  const handlePopoverOpenChange = (open: boolean) => {
    if (open) {
      setStatusNowMs(Date.now());
    }
    setModelPopoverOpen(open);
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return allSelectableModels.filter((m) => {
      if (!matchesProviderFilter(m, providerFilter)) return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        (m.customProviderName?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [allSelectableModels, modelSearch, providerFilter]);

  const groupedModels = useMemo(() => {
    const groups = new Map<string, ModelDefinition[]>();
    for (const model of filteredModels) {
      const groupKey = model.isAutoRoute ? 'auto' : model.provider;
      const list = groups.get(groupKey) ?? [];
      list.push(model);
      groups.set(groupKey, list);
    }

    return PROVIDER_GROUP_ORDER.map((g) => ({
      ...g,
      models: groups.get(g.key) ?? [],
    })).filter((g) => g.models.length > 0);
  }, [filteredModels]);

  const showQuickSections =
    !modelSearch.trim() && providerFilter === 'all';

  const favoriteModelDefs = useMemo(
    () =>
      (favoriteModels ?? [])
        .map((id) => getModelById(id, customModels, liveFetchedModels))
        .filter((m): m is ModelDefinition => Boolean(m && !m.isAutoRoute)),
    [favoriteModels, customModels, liveFetchedModels]
  );

  const recentModelDefs = useMemo(
    () =>
      (recentModels ?? [])
        .filter((id) => !(favoriteModels ?? []).includes(id))
        .map((id) => getModelById(id, customModels, liveFetchedModels))
        .filter((m): m is ModelDefinition => Boolean(m && !m.isAutoRoute)),
    [recentModels, favoriteModels, customModels, liveFetchedModels]
  );

  const renderModelRow = (model: ModelDefinition, keyPrefix: string) => {
    const selected = model.id === currentModel.id;
    const isFav = (favoriteModels ?? []).includes(model.id);
    const availability = getModelAvailability(model);
    const status = availability.status;
    const isSelectable =
      model.isAutoRoute || demoPreviewMode || status === 'available';
    const priceTier =
      !model.isAutoRoute &&
      (model.inputCostPer1M > 0 || model.outputCostPer1M > 0)
        ? getRelativePriceTier(model)
        : null;
    const fast = isFastModel(model);

    return (
      <div
        key={`${keyPrefix}:${model.id}`}
        className={cn(
          'group flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition-colors',
          selected
            ? 'bg-[var(--bg-subtle)] ring-1 ring-[var(--border-strong)]'
            : !isSelectable
              ? 'opacity-45'
              : 'hover:bg-[var(--bg-subtle)]/75'
        )}
      >
        <button
          type="button"
          disabled={!isSelectable}
          aria-disabled={!isSelectable}
          title={
            isSelectable
              ? model.description
              : `${availability.reason}. Add key in Settings or enable Demo Mode.`
          }
          onClick={() => {
            if (!isSelectable) return;
            void switchModelWithHandoff(model.id);
            if (
              model.modes.includes('studio') &&
              !model.modes.includes('chat')
            ) {
              onSwitchToStudio();
            }
            setModelPopoverOpen(false);
          }}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 text-left',
            !isSelectable && 'cursor-not-allowed'
          )}
        >
          {model.isAutoRoute ? (
            <LoomaMark className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
          ) : (
            <Image
              src={model.iconPath}
              alt={model.provider}
              width={15}
              height={15}
              className="shrink-0 opacity-90"
            />
          )}

          <span className="truncate text-xs font-medium text-[var(--text-primary)]">
            {model.name}
          </span>

          {fast && (
            <span className="shrink-0 font-mono text-[10px] text-[var(--text-muted)]">
              Fast
            </span>
          )}

          <span className="ml-auto flex shrink-0 items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
            {!model.isAutoRoute && (
              <span>{formatCompactContext(model.contextWindow)}</span>
            )}
            {priceTier && (
              <span className="text-[var(--text-secondary)]">{priceTier}</span>
            )}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          {!model.isAutoRoute && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFavoriteModel(model.id);
              }}
              aria-label={
                isFav
                  ? `Remove ${model.name} from favorites`
                  : `Add ${model.name} to favorites`
              }
              className={cn(
                'flex size-5 items-center justify-center rounded transition-opacity hover:text-amber-500',
                isFav
                  ? 'opacity-100 text-amber-500'
                  : 'opacity-0 text-[var(--text-muted)] group-hover:opacity-100 focus-visible:opacity-100'
              )}
            >
              <Star className={cn('size-3', isFav && 'fill-amber-500')} />
            </button>
          )}
          <span className="flex size-4 items-center justify-center">
            {selected && (
              <Check className="size-3.5 text-[var(--accent-primary)]" />
            )}
          </span>
        </div>
      </div>
    );
  };

  if (mode === 'compare') {
    return (
      <Popover open={modelPopoverOpen} onOpenChange={handlePopoverOpenChange}>
        <Tooltip>
          <PopoverTrigger
            render={
              <TooltipTrigger
                render={
                  <Button
                    data-tour="model-picker"
                    data-compact={compact ? 'true' : undefined}
                    variant="outline"
                    size="sm"
                    aria-label={`Select compare models (Arena · ${compareModels.length} models)`}
                    className={cn(
                      'h-8 max-w-full rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)] shadow-none hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]',
                      compact ? 'gap-1.5 px-2.5' : 'gap-2 px-3'
                    )}
                  />
                }
              />
            }
          >
            <Columns2
              className="size-3.5 shrink-0 text-[var(--accent-primary)]"
              strokeWidth={1.75}
            />
            <span
              className={
                compact
                  ? 'sr-only'
                  : 'max-w-[140px] truncate text-xs sm:max-w-[190px]'
              }
            >
              Arena · {compareModels.length} models
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-[var(--text-muted)]" />
          </PopoverTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            Arena · {compareModels.length} models
          </TooltipContent>
        </Tooltip>

        <PopoverContent
          className="w-[calc(100vw-2rem)] max-w-[92vw] bg-[var(--bg-surface)] p-0 opacity-100 shadow-lg sm:w-[392px]"
          align="start"
        >
          <div className="space-y-2 border-b border-[var(--border-hairline)] px-3 py-2.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Compare Lineup</span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                Pick up to 4 ({compareModels.length}/4)
              </span>
            </div>
            {(savedCompareLineups ?? []).length > 0 && (
              <div className="flex flex-wrap gap-1">
                {(savedCompareLineups ?? []).map((lineup) => (
                  <button
                    key={lineup.id}
                    type="button"
                    onClick={() => applyCompareLineup(lineup.id)}
                    className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)]/40 hover:text-[var(--text-primary)]"
                  >
                    {lineup.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="max-h-80 overflow-y-auto p-1.5">
            {compareEligibleModels.map((model) => {
              const selected = compareModels.includes(model.id);
              const disabledAtCap = !selected && compareModels.length >= 4;
              const availability = getModelAvailability(model);
              const status = availability.status;
              const unavailable =
                !demoPreviewMode && status !== 'available' && !selected;
              const isDisabled = disabledAtCap || unavailable;
              return (
                <button
                  key={model.id}
                  type="button"
                  disabled={isDisabled}
                  aria-disabled={isDisabled}
                  title={
                    unavailable
                      ? `${availability.reason}. Enable in Settings or Demo Mode.`
                      : model.description
                  }
                  onClick={() => toggleCompareModel(model.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors',
                    selected
                      ? 'bg-[var(--bg-subtle)] ring-1 ring-[var(--border-hairline)]'
                      : isDisabled
                        ? 'cursor-not-allowed opacity-40'
                        : 'hover:bg-[var(--bg-subtle)]/70'
                  )}
                >
                  <Image
                    src={model.iconPath}
                    alt={model.provider}
                    width={15}
                    height={15}
                    className="shrink-0"
                  />
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-[var(--text-primary)]">
                    {model.name}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {formatCompactContext(model.contextWindow)}
                  </span>
                  {selected && (
                    <Check className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                  )}
                </button>
              );
            })}
          </div>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Popover open={modelPopoverOpen} onOpenChange={handlePopoverOpenChange}>
      <Tooltip>
        <PopoverTrigger
          render={
            <TooltipTrigger
              render={
                <Button
                  data-tour="model-picker"
                  data-compact={compact ? 'true' : undefined}
                  variant="outline"
                  size="sm"
                  aria-label={`Select AI model (${currentModel.name})`}
                  title={`${currentModel.name} · Switch AI model`}
                  className={cn(
                    'h-8 max-w-full rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)] shadow-none hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]',
                    compact ? 'gap-1.5 px-2.5' : 'gap-2 px-3'
                  )}
                />
              }
            />
          }
        >
          <span className="sr-only">Select AI model: </span>
          {currentModel.isAutoRoute ? (
            <LoomaMark className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
          ) : (
            <Image
              src={currentModel.iconPath}
              alt=""
              width={15}
              height={15}
              className="shrink-0"
            />
          )}
          <span
            className={
              compact
                ? 'max-w-[76px] truncate text-[11px] font-medium'
                : 'max-w-[120px] truncate text-xs sm:max-w-[175px]'
            }
          >
            {compact && currentModel.isAutoRoute ? 'Auto' : currentModel.name}
          </span>
          {!compact && (
            <span className="hidden rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)] @[740px]/topbar:inline-flex">
              {currentModel.isAutoRoute
                ? 'AUTO'
                : formatCompactContext(currentModel.contextWindow)}
            </span>
          )}
          <ChevronDown className="size-3.5 shrink-0 text-[var(--text-muted)]" />
        </PopoverTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {currentModel.name} · Switch AI model
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        className="w-[calc(100vw-2rem)] max-w-[92vw] overflow-hidden bg-[var(--bg-surface)] p-0 opacity-100 shadow-xl sm:w-[400px]"
        align="start"
      >
        {/* Minimalist Search + Single-Row Provider Filter */}
        <div className="space-y-2 border-b border-[var(--border-hairline)] p-2.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Search models..."
                aria-label="Search models"
                className="h-8 border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-8 text-xs shadow-none"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              disabled={fetchingLive}
              onClick={() => void handleRefreshLive()}
              title="Refresh live models"
              aria-label="Fetch Live Models"
              className="size-8 shrink-0 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw
                className={cn('size-3.5', fetchingLive && 'animate-spin')}
              />
            </Button>
          </div>

          <div
            role="tablist"
            aria-label="Filter models by provider"
            className="flex items-center gap-1 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {PROVIDER_FILTER_CHIPS.map((chip) => {
              const active = providerFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setProviderFilter(chip.key)}
                  className={cn(
                    'shrink-0 rounded-md px-2 py-1 text-[11px] font-medium transition-colors',
                    active
                      ? 'bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)]/60 pt-1.5">
            <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
              <span>Policy</span>
              <select
                aria-label="Auto-route policy"
                value={routingPolicy ?? 'best_quality'}
                onChange={(e) =>
                  setRoutingPolicy(e.target.value as RoutingPolicy)
                }
                className="h-6 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {ROUTING_POLICY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => setShowRoutingLog((prev) => !prev)}
              className={cn(
                'rounded px-2 py-0.5 font-mono text-[10px] font-medium transition-colors',
                showRoutingLog
                  ? 'bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              )}
            >
              Routing Log ({(routingLogs ?? []).length})
            </button>
          </div>
        </div>

        {showRoutingLog ? (
          <div className="max-h-80 overflow-y-auto p-3">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Routing Log
                </div>
                <div className="font-mono text-[10px] tabular-nums text-[var(--status-live)]">
                  $
                  {(routingLogs ?? [])
                    .reduce((sum, entry) => sum + (entry.estimatedSavingsUsd ?? 0), 0)
                    .toFixed(4)}{' '}
                  saved
                </div>
              </div>
              {(routingLogs ?? []).length > 0 && (
                <button
                  type="button"
                  onClick={clearRoutingLogs}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Clear
                </button>
              )}
            </div>
            {(routingLogs ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                Send prompts with Auto-Route to see routing decisions.
              </p>
            ) : (
              <div className="space-y-1.5">
                {(routingLogs ?? []).slice(0, 15).map((entry) => {
                  const def = getModelById(entry.selectedModelId, customModels);
                  return (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-2.5 py-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[var(--text-primary)]">
                          {def?.name ?? entry.selectedModelId}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--status-live)]">
                          −${entry.estimatedSavingsUsd.toFixed(4)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                        {entry.reason}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="max-h-80 overflow-y-auto p-1.5">
            {showQuickSections && favoriteModelDefs.length > 0 && (
              <div className="mb-1.5 pb-1.5 border-b border-[var(--border-hairline)]/70">
                <div className="px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Favorites
                </div>
                <div className="space-y-0.5">
                  {favoriteModelDefs.map((m) => renderModelRow(m, 'fav'))}
                </div>
              </div>
            )}

            {showQuickSections && recentModelDefs.length > 0 && (
              <div className="mb-1.5 pb-1.5 border-b border-[var(--border-hairline)]/70">
                <div className="px-2 py-1 font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Recent
                </div>
                <div className="space-y-0.5">
                  {recentModelDefs.map((m) => renderModelRow(m, 'recent'))}
                </div>
              </div>
            )}

            {groupedModels.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                <p className="text-xs text-[var(--text-secondary)]">
                  No matching models.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setProviderFilter('all');
                    setModelSearch('');
                  }}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Reset filter
                </button>
              </div>
            ) : (
              groupedModels.map((group, groupIdx) => (
                <div
                  key={group.key}
                  className={cn(
                    groupIdx > 0 &&
                      'mt-1.5 border-t border-[var(--border-hairline)]/70 pt-1.5'
                  )}
                >
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      {group.label}
                    </span>
                    {group.key !== 'auto' && group.key !== 'kling' && (
                      <ProviderStatusBadge status={getProviderStatus(group.key)} />
                    )}
                  </div>

                  <div className="space-y-0.5">
                    {group.models.map((model) => renderModelRow(model, 'grp'))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Minimalist Single-Row Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <Cpu className="size-3 shrink-0 text-[var(--text-muted)]" />
            <select
              aria-label="Orchestration Layer Model"
              value={resolvedOrchestratorId}
              onChange={(e) => setOrchestratorModel(e.target.value)}
              className="h-6 max-w-[160px] truncate rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 text-[11px] font-medium text-[var(--text-primary)]"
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
            className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--bg-surface)]"
          >
            <Plus className="size-3" />
            <span>API Keys</span>
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export const ModelPickerPopover = memo(ModelPickerPopoverImpl);
