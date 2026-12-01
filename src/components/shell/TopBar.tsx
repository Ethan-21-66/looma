'use client';

import { Suspense, useMemo, useState, useSyncExternalStore } from 'react';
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
  Check,
  ChevronDown,
  Columns2,
  Cpu,
  Eye,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Video,
} from 'lucide-react';
import {
  DEFAULT_MODEL_ID,
  getModelById,
  getModelsByMode,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { AIProvider, ModelDefinition } from '@/types/ai';
import type { ThreadMode } from '@/types/database';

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
  { key: 'auto', label: 'Smart Routing' },
  { key: 'gemini', label: 'Google Gemini' },
  { key: 'anthropic', label: 'Anthropic Claude' },
  { key: 'openai', label: 'OpenAI' },
  { key: 'openrouter', label: 'OpenRouter & Open Weights' },
  { key: 'custom', label: 'Custom Providers' },
  { key: 'kling', label: 'Media Studio' },
];

const emptySubscribe = () => () => {};

function ThemeToggleButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const isDark = mounted ? resolvedTheme === 'dark' : true;

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label="Toggle theme"
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
    >
      {isDark ? (
        <Sun className="size-4" strokeWidth={1.75} />
      ) : (
        <Moon className="size-4" strokeWidth={1.75} />
      )}
    </Button>
  );
}

export function TopBar() {
  const router = useRouter();
  const pathname = usePathname();
  const [modelSearch, setModelSearch] = useState('');

  const {
    activeModel,
    compareModels,
    customModels,
    connectedProviders,
    mode,
    isCanvasOpen,
    activeThreadId,
    messagesByThread,
    sessionTokens,
    sessionInputTokens,
    sessionOutputTokens,
    sessionCostUsd,
    sessionUsageByModel,
    switchModelWithHandoff,
    compressThreadContextNow,
    resetSessionUsage,
    toggleCompareModel,
    setMode,
    setMobileRailOpen,
    toggleCanvas,
    setCommandPaletteOpen,
  } = useWorkspaceStore();

  const allChatModels = useMemo(
    () => getModelsByMode('chat', customModels),
    [customModels]
  );
  const allSelectableModels = useMemo(
    () => [...allChatModels, ...getModelsByMode('studio', customModels)],
    [allChatModels, customModels]
  );
  const compareEligibleModels = useMemo(
    () => allChatModels.filter((m) => !m.isAutoRoute),
    [allChatModels]
  );

  const normalizedActiveModel = resolveActiveModelId(
    activeModel || DEFAULT_MODEL_ID
  );
  const currentModel =
    getModelById(normalizedActiveModel, customModels) ??
    getModelById(DEFAULT_MODEL_ID)!;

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
    <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-card/75 px-3 backdrop-blur-xl sm:px-4">
      {/* Left: Mobile drawer trigger + Model Picker */}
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
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  data-tour="model-picker"
                  variant="outline"
                  size="sm"
                  aria-label="Select compare models"
                  className="h-8 gap-2 border-border/80 bg-background/70 px-2.5 font-medium shadow-xs"
                />
              }
            >
              <Columns2 className="size-3.5 text-primary" strokeWidth={1.75} />
              <span className="max-w-[170px] truncate text-xs sm:max-w-[230px]">
                Arena: {compareModels.length} models
              </span>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </DropdownMenuTrigger>

            <DropdownMenuContent className="w-80" align="start">
              <DropdownMenuLabel>
                Select 2–3 Arena Models ({compareModels.length}/3)
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <div className="max-h-72 overflow-y-auto">
                {compareEligibleModels.map((model) => {
                  const selected = compareModels.includes(model.id);
                  const connected = isProviderConnected(model.provider);
                  return (
                    <DropdownMenuItem
                      key={model.id}
                      onClick={(e) => {
                        e.preventDefault();
                        toggleCompareModel(model.id);
                      }}
                      className="flex items-start gap-2.5 py-2"
                    >
                      <Image
                        src={model.iconPath}
                        alt={model.provider}
                        width={18}
                        height={18}
                        className="mt-0.5 shrink-0"
                      />
                      <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-medium">
                            {model.name}
                          </span>
                          <span
                            className={cn(
                              'size-1.5 shrink-0 rounded-full',
                              connected
                                ? 'bg-emerald-500'
                                : 'bg-muted-foreground/40'
                            )}
                            title={
                              connected
                                ? 'Live key active'
                                : 'Mock / unconfigured'
                            }
                          />
                        </div>
                        <span className="line-clamp-1 text-xs text-muted-foreground">
                          {model.description}
                        </span>
                      </div>
                      {selected && (
                        <Check className="mt-0.5 size-4 text-primary" />
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  data-tour="model-picker"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 border-border/80 bg-background/70 px-2.5 font-medium shadow-xs"
                />
              }
            >
              <Image
                src={currentModel.iconPath}
                alt={currentModel.provider}
                width={16}
                height={16}
                className="shrink-0"
              />
              <span className="max-w-[140px] truncate sm:max-w-[200px]">
                {currentModel.name}
              </span>
              <Badge
                variant="secondary"
                className="hidden px-1.5 py-0 text-[10px] font-mono sm:inline-flex"
              >
                {currentModel.isAutoRoute
                  ? 'AUTO'
                  : `${Math.round(safeContextWindow / 1000)}K`}
              </Badge>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </DropdownMenuTrigger>

            <DropdownMenuContent className="w-80 p-0" align="start">
              <div
                className="border-b border-border p-2"
                onKeyDown={(e) => e.stopPropagation()}
              >
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={modelSearch}
                    onChange={(e) => setModelSearch(e.target.value)}
                    placeholder="Filter models or providers..."
                    className="h-7 pl-8 text-xs"
                  />
                </div>
              </div>

              <div className="max-h-80 overflow-y-auto p-1">
                {groupedModels.map((group, groupIdx) => (
                  <div key={group.key}>
                    {groupIdx > 0 && <DropdownMenuSeparator />}
                    <DropdownMenuLabel className="flex items-center justify-between text-[10px] tracking-wider uppercase text-muted-foreground">
                      <span>{group.label}</span>
                      {group.key !== 'auto' && group.key !== 'kling' && (
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 font-normal normal-case',
                            isProviderConnected(group.key)
                              ? 'text-emerald-500'
                              : 'text-muted-foreground/70'
                          )}
                        >
                          <span
                            className={cn(
                              'size-1.5 rounded-full',
                              isProviderConnected(group.key)
                                ? 'bg-emerald-500'
                                : 'bg-muted-foreground/40'
                            )}
                          />
                          {isProviderConnected(group.key)
                            ? 'Connected'
                            : 'Dev stream'}
                        </span>
                      )}
                    </DropdownMenuLabel>
                    {group.models.map((model) => {
                      const selected = model.id === currentModel.id;
                      return (
                        <DropdownMenuItem
                          key={model.id}
                          onClick={() => {
                            void switchModelWithHandoff(model.id);
                            if (
                              model.modes.includes('studio') &&
                              !model.modes.includes('chat')
                            ) {
                              handleModeChange('studio');
                            }
                          }}
                          className="flex items-start gap-2.5 py-2"
                        >
                          <Image
                            src={model.iconPath}
                            alt={model.provider}
                            width={18}
                            height={18}
                            className="mt-0.5 shrink-0"
                          />
                          <div className="flex min-w-0 flex-1 flex-col">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate font-medium">
                                {model.name}
                              </span>
                              {model.badge && (
                                <Badge
                                  variant="secondary"
                                  className="h-4 px-1 text-[10px]"
                                >
                                  {model.badge}
                                </Badge>
                              )}
                              {model.supportsVision && !model.isAutoRoute && (
                                <Eye
                                  className="size-3 text-muted-foreground"
                                  aria-label="Vision capable"
                                />
                              )}
                            </div>
                            <span className="line-clamp-1 text-xs text-muted-foreground">
                              {model.description}
                            </span>
                          </div>
                          {selected && (
                            <Check className="mt-0.5 size-4 text-primary" />
                          )}
                        </DropdownMenuItem>
                      );
                    })}
                  </div>
                ))}
              </div>

              <DropdownMenuSeparator />
              <div className="p-1">
                <Link
                  href="/settings#custom-models"
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-primary hover:bg-muted"
                >
                  <Plus className="size-3.5" />
                  <span>Add Custom OpenAI-Compatible Model</span>
                </Link>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Center: Mode Switcher */}
      <nav
        data-tour="mode-toggle"
        aria-label="Workspace mode"
        className="hidden items-center rounded-lg border border-border/80 bg-muted/60 p-0.5 sm:flex"
      >
        {MODE_OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = mode === option.value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => handleModeChange(option.value)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-all',
                active
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="size-3.5" strokeWidth={1.75} />
              <span>{option.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right: Command Palette, Interactive Token HUD, Theme, Canvas & Auth */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Open command palette"
          className="hidden h-8 gap-1.5 border-border/80 bg-background/60 px-2 text-xs text-muted-foreground md:inline-flex"
        >
          <Search className="size-3.5" strokeWidth={1.75} />
          <kbd className="rounded bg-muted px-1 font-mono text-[10px]">⌘K</kbd>
        </Button>

        {/* Interactive Token, Context & Cost HUD Popover */}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                type="button"
                data-tour="usage-hud"
                variant="outline"
                size="sm"
                title="Inspect session tokens, cost & context window"
                className="hidden h-8 items-center gap-1.5 rounded-full border-border/80 bg-muted/50 px-2.5 font-mono text-[11px] text-muted-foreground hover:text-foreground md:inline-flex"
              />
            }
          >
            <Cpu className="size-3 text-primary" strokeWidth={1.75} />
            <span>{safeSessionTokens.toLocaleString()} tok</span>
            <span className="opacity-40">·</span>
            <span>${safeCostUsd.toFixed(4)}</span>
          </PopoverTrigger>

          <PopoverContent className="w-80 p-3" align="end">
            <LocalErrorBoundary title="Usage HUD Fallback">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">
                  Session Usage & Context
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={resetSessionUsage}
                  className="h-6 gap-1 px-2 text-[11px]"
                >
                  <RotateCcw className="size-3" />
                  Reset
                </Button>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/40 p-2 text-center text-[11px]">
                <div>
                  <div className="text-muted-foreground">Input</div>
                  <div className="font-mono font-semibold">
                    {safeInputTokens.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Output</div>
                  <div className="font-mono font-semibold">
                    {safeOutputTokens.toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-muted-foreground">Est. Cost</div>
                  <div className="font-mono font-semibold text-primary">
                    ${safeCostUsd.toFixed(4)}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-muted-foreground">
                    Thread Context ({currentModel?.name ?? normalizedActiveModel})
                  </span>
                  <span className="shrink-0 font-mono">
                    {activeThreadEstimatedTokens.toLocaleString()} /{' '}
                    {Math.round(safeContextWindow / 1000)}K ({contextRatio}%)
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      contextRatio > 80 ? 'bg-amber-500' : 'bg-primary'
                    )}
                    style={{ width: `${Math.max(4, contextRatio)}%` }}
                  />
                </div>
              </div>

              {safeModelUsageList.length > 0 && (
                <div className="mt-3 space-y-1 border-t border-border pt-2">
                  <div className="text-[10px] font-semibold uppercase text-muted-foreground">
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
                        <span className="font-mono text-muted-foreground">
                          {(entryIn + entryOut).toLocaleString()} · $
                          {entryCost.toFixed(4)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {activeThreadId && activeThreadMessages.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void compressThreadContextNow(activeThreadId)}
                  className="mt-3 w-full gap-1.5 text-xs"
                >
                  <Layers className="size-3.5 text-primary" />
                  Compress Context Now
                </Button>
              )}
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
          className="h-8 gap-1.5 px-2"
        >
          {isCanvasOpen ? (
            <PanelRightClose className="size-4 text-primary" strokeWidth={1.75} />
          ) : (
            <PanelRightOpen className="size-4" strokeWidth={1.75} />
          )}
          <span className="hidden text-xs lg:inline">Canvas</span>
        </Button>

        <Suspense
          fallback={
            <div className="h-8 w-16 animate-pulse rounded-md bg-muted" />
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
                <Button size="sm" className="hidden h-8 gap-1 text-xs sm:inline-flex">
                  <Sparkles className="size-3" />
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
