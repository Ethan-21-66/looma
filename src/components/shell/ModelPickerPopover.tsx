'use client';

import { memo, useMemo, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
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
  hint: string;
}> = [
  { value: 'best_quality', label: 'Best Quality', hint: 'Balanced intent match' },
  { value: 'fastest', label: 'Fastest', hint: 'Lowest latency' },
  { value: 'cheapest', label: 'Cheapest', hint: 'Minimal cost' },
  { value: 'privacy_first', label: 'Privacy-First', hint: 'Local / zero-retention' },
];

const PROVIDER_GROUP_ORDER: Array<{
  key: 'auto' | AIProvider;
  label: string;
}> = [
  { key: 'auto', label: 'Intelligent Routing' },
  { key: 'gemini', label: 'Google Gemini 4 & 3.5' },
  { key: 'groq', label: 'Groq (LPU Fast Inference)' },
  { key: 'cohere', label: 'Cohere (Command A & RAG)' },
  { key: 'openrouter', label: 'OpenRouter (Free Models)' },
  { key: 'mistral', label: 'Mistral AI' },
  { key: 'anthropic', label: 'Anthropic' },
  { key: 'openai', label: 'OpenAI' },
  { key: 'custom', label: 'Local & Custom Providers' },
  { key: 'kling', label: 'Media Studio' },
];

function formatContextTag(contextWindow: number): string {
  if (contextWindow >= 1_000_000) {
    return `${Math.round(contextWindow / 1_000_000)}M ctx`;
  }
  return `${Math.round(contextWindow / 1000)}K ctx`;
}

function formatPricePer1M(model: ModelDefinition): string {
  if (model.isAutoRoute) return 'Dynamic pricing';
  if (model.provider === 'custom') return 'Local / Custom';
  if (model.provider === 'kling') return 'Per-job / BYOK';
  if (model.inputCostPer1M === 0 && model.outputCostPer1M === 0) {
    return 'n/a';
  }
  return `$${model.inputCostPer1M.toFixed(2)} in · $${model.outputCostPer1M.toFixed(2)} out / 1M`;
}

function getCapabilityBadges(model: ModelDefinition): string[] {
  const tags: string[] = [];
  if (model.isAutoRoute) {
    return ['Routing', 'Vision', 'Tools'];
  }
  if (model.supportsVision) {
    tags.push('Vision');
  }
  const lower = `${model.id} ${model.badge ?? ''} ${model.description}`.toLowerCase();
  if (
    lower.includes('reason') ||
    lower.includes('deep') ||
    lower.includes('carbon') ||
    lower.includes('neon') ||
    lower.includes('astra') ||
    lower.includes('opus') ||
    lower.includes('r1')
  ) {
    tags.push('Reasoning');
  }
  if (model.supportsTools) {
    tags.push('Tools');
  }
  if (
    lower.includes('flash') ||
    lower.includes('luna') ||
    lower.includes('haiku') ||
    lower.includes('hydrogen') ||
    lower.includes('fast')
  ) {
    tags.push('Fast');
  }
  tags.push(formatContextTag(model.contextWindow));
  return tags.slice(0, 5);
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

function ProviderStatusPill({
  status,
}: {
  status: ProviderAvailabilityStatus;
}) {
  if (status === 'offline') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-slate-500/30 bg-slate-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
        <WifiOff className="size-3 shrink-0" />
        <span>Offline</span>
      </span>
    );
  }
  if (status === 'rate_limited') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
        <AlertCircle className="size-3 shrink-0" />
        <span>Rate-Limited</span>
      </span>
    );
  }
  if (status === 'invalid_key') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-red-700 dark:text-red-300">
        <ShieldAlert className="size-3 shrink-0" />
        <span>Invalid Key</span>
      </span>
    );
  }
  if (status === 'deprecated') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300">
        <AlertCircle className="size-3 shrink-0" />
        <span>Deprecated</span>
      </span>
    );
  }
  if (status === 'error') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-red-700 dark:text-red-300">
        <AlertCircle className="size-3 shrink-0" />
        <span>Error</span>
      </span>
    );
  }
  if (status === 'available') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-[var(--status-live)]/35 bg-[var(--status-live)]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--status-live)]">
        <CheckCircle2 className="size-3 shrink-0" />
        <span>Available</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)]">
      <KeyRound className="size-3 shrink-0" />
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
        m.description.toLowerCase().includes(q) ||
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
    const caps = getCapabilityBadges(model);
    const availability = getModelAvailability(model);
    const status = availability.status;
    const isSelectable =
      model.isAutoRoute || demoPreviewMode || status === 'available';

    return (
      <div
        key={`${keyPrefix}:${model.id}`}
        className={cn(
          'flex items-start gap-2 rounded-lg px-2 py-2 transition-colors',
          selected
            ? 'border border-[var(--border-strong)] bg-[var(--bg-subtle)]'
            : !isSelectable
              ? 'border border-transparent opacity-60'
              : 'border border-transparent hover:bg-[var(--bg-subtle)]/75'
        )}
      >
        <button
          type="button"
          disabled={!isSelectable}
          aria-disabled={!isSelectable}
          title={
            isSelectable
              ? undefined
              : `${availability.reason}. Configure in Settings or enable Demo Preview.`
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
            'flex min-w-0 flex-1 items-start gap-2.5 text-left',
            !isSelectable && 'cursor-not-allowed'
          )}
        >
          {model.isAutoRoute ? (
            <LoomaMark className="mt-0.5 size-4 shrink-0 text-[var(--text-primary)]" />
          ) : (
            <Image
              src={model.iconPath}
              alt={model.provider}
              width={18}
              height={18}
              className="mt-0.5 shrink-0"
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {model.name}
              </span>
              {model.badge && (
                <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] ring-1 ring-[var(--border-hairline)]">
                  {model.badge}
                </span>
              )}
              {!model.isAutoRoute && <ProviderStatusPill status={status} />}
            </div>

            <p className="text-[11px] leading-snug text-[var(--text-secondary)]">
              {model.description}
            </p>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {caps.map((cap) => (
                <span
                  key={cap}
                  className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                >
                  {cap}
                </span>
              ))}
              <span className="ml-auto flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1 py-0.25 text-[10px] font-semibold text-[var(--text-secondary)]">
                  {getRelativePriceTier(model)}
                </span>
                <span>{formatPricePer1M(model)}</span>
              </span>
            </div>
          </div>
        </button>

        <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
          {!model.isAutoRoute && (
            <Tooltip>
              <TooltipTrigger
                render={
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
                    className="flex size-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--accent-primary)]"
                  >
                    <Star
                      className={cn(
                        'size-3.5',
                        isFav && 'fill-amber-500 text-amber-500'
                      )}
                    />
                  </button>
                }
              />
              <TooltipContent side="left">
                {isFav ? 'Remove from favorites' : 'Pin to favorites'}
              </TooltipContent>
            </Tooltip>
          )}
          {selected && (
            <Check className="size-3.5 text-[var(--accent-primary)]" />
          )}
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
          className="w-[calc(100vw-2rem)] max-w-[92vw] bg-[var(--bg-surface)] p-0 opacity-100 sm:w-[480px]"
          align="start"
        >
          <div className="space-y-2 border-b border-[var(--border-hairline)] px-3.5 py-2.5">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Split Arena Lineup</span>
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
              const unavailable = !demoPreviewMode && status !== 'available' && !selected;
              const isDisabled = disabledAtCap || unavailable;
              return (
                <button
                  key={model.id}
                  type="button"
                  disabled={isDisabled}
                  aria-disabled={isDisabled}
                  title={unavailable ? `${availability.reason}. Enable in Settings or Demo Preview.` : undefined}
                  onClick={() => toggleCompareModel(model.id)}
                  className={cn(
                    'flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                    selected
                      ? 'border border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
                      : isDisabled
                        ? 'cursor-not-allowed border border-transparent opacity-45'
                        : 'border border-transparent hover:bg-[var(--bg-subtle)]/70'
                  )}
                >
                  <Image
                    src={model.iconPath}
                    alt={model.provider}
                    width={16}
                    height={16}
                    className="mt-0.5 shrink-0"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-[var(--text-primary)]">
                        {model.name}
                      </span>
                      <ProviderStatusPill status={status} />
                    </div>
                    <span className="text-[11px] leading-snug text-[var(--text-secondary)]">
                      {model.description}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {formatPricePer1M(model)}
                  </span>
                  {selected && (
                    <Check className="mt-0.5 size-3.5 shrink-0 text-[var(--accent-primary)]" />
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
            <LoomaMark className="size-3.5 shrink-0 text-[var(--text-primary)]" />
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
                ? 'sr-only'
                : 'max-w-[120px] truncate text-xs sm:max-w-[175px]'
            }
          >
            {currentModel.name}
          </span>
          {!compact && (
            <span className="hidden rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[var(--text-secondary)] @[740px]/topbar:inline-flex">
              {currentModel.isAutoRoute
                ? 'AUTO'
                : currentModel.contextWindow >= 1_000_000
                  ? `${Math.round(currentModel.contextWindow / 1_000_000)}M`
                  : `${Math.round(currentModel.contextWindow / 1000)}K`}
            </span>
          )}
          <ChevronDown className="size-3.5 shrink-0 text-[var(--text-muted)]" />
        </PopoverTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {currentModel.name} · Switch AI model
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        className="w-[calc(100vw-2rem)] max-w-[92vw] bg-[var(--bg-surface)] p-0 opacity-100 sm:w-[480px]"
        align="start"
      >
        {/* Search + Provider Filter Chips */}
        <div className="space-y-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <Input
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Search models, capabilities, pricing, or providers..."
                aria-label="Search models"
                className="h-8 border-[var(--border-hairline)] bg-[var(--bg-subtle)] pl-8 text-xs shadow-none"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={fetchingLive}
              onClick={() => void handleRefreshLive()}
              title="Fetch Live Models (bypass 5m cache)"
              aria-label="Fetch Live Models"
              className="h-8 gap-1 border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 font-mono text-[10px] shadow-none"
            >
              <RefreshCw className={cn('size-3', fetchingLive && 'animate-spin')} />
              <span>Live</span>
            </Button>
          </div>

          <div
            role="tablist"
            aria-label="Filter models by provider"
            className="flex flex-wrap gap-1"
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
                    'rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                    active
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div
              role="group"
              aria-label="Auto-route policy"
              className="flex flex-wrap items-center gap-1"
            >
              <span className="mr-0.5 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Policy:
              </span>
              {ROUTING_POLICY_OPTIONS.map((opt) => {
                const activePolicy = (routingPolicy ?? 'best_quality') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    title={opt.hint}
                    onClick={() => setRoutingPolicy(opt.value)}
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                      activePolicy
                        ? 'bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] ring-1 ring-[var(--accent-primary)]/40'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setShowRoutingLog((prev) => !prev)}
              className={cn(
                'shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors',
                showRoutingLog
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              Routing Log ({(routingLogs ?? []).length})
            </button>
          </div>
        </div>

        {showRoutingLog ? (
          <div className="max-h-96 overflow-y-auto bg-[var(--bg-surface)] p-3">
            <div className="mb-2 flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Smart Routing Log
                </div>
                <div className="font-mono text-[11px] tabular-nums text-[var(--status-live)]">
                  $
                  {(routingLogs ?? [])
                    .reduce((sum, entry) => sum + (entry.estimatedSavingsUsd ?? 0), 0)
                    .toFixed(4)}{' '}
                  est. saved vs flagship baseline
                </div>
              </div>
              {(routingLogs ?? []).length > 0 && (
                <button
                  type="button"
                  onClick={clearRoutingLogs}
                  className="text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Clear log
                </button>
              )}
            </div>
            {(routingLogs ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--text-muted)]">
                Send prompts with Auto-Route selected to inspect routing choices and cost savings.
              </p>
            ) : (
              <div className="space-y-1.5">
                {(routingLogs ?? []).slice(0, 20).map((entry) => {
                  const def = getModelById(entry.selectedModelId, customModels);
                  return (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 p-2 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {def?.name ?? entry.selectedModelId}
                        </span>
                        <span className="font-mono text-[10px] text-[var(--status-live)]">
                          −${entry.estimatedSavingsUsd.toFixed(4)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                        {entry.reason} ·{' '}
                        <span className="uppercase">{entry.policy.replace('_', ' ')}</span>
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[10px] text-[var(--text-muted)]">
                        “{entry.promptPreview}”
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
        <div className="max-h-96 overflow-y-auto bg-[var(--bg-surface)] p-2">
          {showQuickSections && favoriteModelDefs.length > 0 && (
            <div className="mb-2 border-b border-[var(--border-hairline)] pb-2">
              <div className="flex items-center gap-1.5 px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                <Star className="size-3 fill-amber-500 text-amber-500" />
                <span>Favorites</span>
              </div>
              <div className="space-y-0.5">
                {favoriteModelDefs.map((m) => renderModelRow(m, 'fav'))}
              </div>
            </div>
          )}

          {showQuickSections && recentModelDefs.length > 0 && (
            <div className="mb-2 border-b border-[var(--border-hairline)] pb-2">
              <div className="px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Recently Used
              </div>
              <div className="space-y-0.5">
                {recentModelDefs.map((m) => renderModelRow(m, 'recent'))}
              </div>
            </div>
          )}

          {groupedModels.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
              <p className="text-xs text-[var(--text-secondary)]">
                {providerFilter === 'local' && customModels.length === 0
                  ? 'No local or custom OpenAI-compatible endpoints connected yet.'
                  : 'No models match your current filter.'}
              </p>
              {providerFilter === 'local' ? (
                <Link
                  href="/settings#custom-models"
                  onClick={() => setModelPopoverOpen(false)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  <span>Connect Ollama / LM Studio / Custom Endpoint</span>
                  <ArrowRight className="size-3.5" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setProviderFilter('all');
                    setModelSearch('');
                  }}
                  className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            groupedModels.map((group, groupIdx) => (
              <div
                key={group.key}
                className={cn(
                  groupIdx > 0 &&
                    'mt-2 border-t border-[var(--border-hairline)] pt-2'
                )}
              >
                <div className="flex items-center justify-between px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>{group.label}</span>
                  {group.key !== 'auto' && group.key !== 'kling' && (
                    <ProviderStatusPill status={getProviderStatus(group.key)} />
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

        {/* Solid Footer: Orchestration Layer & Settings Link */}
        <div className="space-y-1 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2">
          <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1">
            <Link
              href="/settings#orchestrator"
              onClick={() => setModelPopoverOpen(false)}
              className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              title="Configure Orchestration Layer Model"
            >
              <Cpu className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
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
              className="h-6 max-w-[155px] rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 text-[11px] font-medium text-[var(--text-primary)]"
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
            className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-xs font-medium text-[var(--accent-primary)] transition-colors hover:bg-[var(--bg-surface)]"
          >
            <span className="flex items-center gap-1.5">
              <Plus className="size-3.5" />
              <span>Add Custom / Local Model or API Key</span>
            </span>
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export const ModelPickerPopover = memo(ModelPickerPopoverImpl);
