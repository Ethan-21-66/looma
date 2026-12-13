'use client';

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Activity,
  CheckCircle2,
  Compass,
  Database,
  Download,
  ExternalLink,
  Keyboard,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Palette,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import {
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  getModelById,
  MODEL_CATALOG,
  RECOMMENDED_ORCHESTRATOR_MODEL_IDS,
  resolveModelAvailabilityStatus,
} from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PromptPresetsManager } from '@/components/settings/PromptPresetsManager';
import { UsageDashboardTab } from '@/components/settings/UsageDashboardTab';
import {
  isClerkSessionSignedIn,
  subscribeClerkSessionChange,
  syncThemePreference,
  useWorkspaceStore,
} from '@/stores/useWorkspaceStore';
import type { ApiKeyProvider } from '@/types/database';

type SettingsTabId =
  | 'general'
  | 'models'
  | 'keys'
  | 'usage'
  | 'appearance'
  | 'data-privacy'
  | 'shortcuts';

const SETTINGS_TABS: Array<{ id: SettingsTabId; label: string; keywords: string }> = [
  { id: 'general', label: 'General', keywords: 'health database presets prompt slash tour demo' },
  { id: 'models', label: 'Models', keywords: 'default orchestrator custom ollama openrouter live' },
  { id: 'keys', label: 'Keys', keywords: 'api byok aes-256-gcm gemini openai anthropic kling tavily test' },
  { id: 'usage', label: 'Usage', keywords: 'cost tokens daily monthly spend budget alert csv' },
  { id: 'appearance', label: 'Appearance', keywords: 'dark light theme ambient motion reduced' },
  { id: 'data-privacy', label: 'Data & Privacy', keywords: 'privacy mode ephemeral incognito history retention export json delete summarize compress' },
  { id: 'shortcuts', label: 'Shortcuts', keywords: 'keyboard hotkeys cmd k n f ?' },
];

interface HealthResponse {
  ok: boolean;
  status: string;
  database: string;
  mode: string;
  message: string;
  timestamp: string;
}

interface KeySummary {
  provider: ApiKeyProvider;
  keyHint: string;
  isValid: boolean;
  updatedAt: string;
}

interface TestConnectionResult {
  ok: boolean;
  status?: 'valid' | 'invalid' | 'rate_limited';
  latencyMs: number;
  message: string;
}

const PROVIDERS: Array<{
  id: ApiKeyProvider;
  label: string;
  placeholder: string;
  guide: string;
  keyUrl: string;
}> = [
  {
    id: 'gemini',
    label: 'Google Gemini',
    placeholder: 'AIzaSy...',
    guide: 'Create a free or pay-as-you-go Gemini API key in Google AI Studio',
    keyUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    placeholder: 'sk-...',
    guide: 'Generate a secret API key from OpenAI Platform',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    placeholder: 'sk-ant-...',
    guide: 'Create an API key in Anthropic Console',
    keyUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (100+ Models)',
    placeholder: 'sk-or-...',
    guide: 'Get one unified key for DeepSeek, Llama, Qwen, Mistral & more',
    keyUrl: 'https://openrouter.ai/keys',
  },
  {
    id: 'groq',
    label: 'Groq (LPU Inference)',
    placeholder: 'gsk_...',
    guide: 'Get an ultra-fast Groq API key for GPT-OSS 120B, Qwen 3.8 & ALLaM',
    keyUrl: 'https://console.groq.com/keys',
  },
  {
    id: 'cohere',
    label: 'Cohere (Command A)',
    placeholder: 'co-...',
    guide: 'Create a Cohere API key for Command A, Vision & Reasoning models',
    keyUrl: 'https://dashboard.cohere.com/api-keys',
  },
  {
    id: 'mistral',
    label: 'Mistral AI',
    placeholder: 'mis-...',
    guide: 'Generate a Mistral API key for custom or Mistral endpoints',
    keyUrl: 'https://console.mistral.ai/api-keys',
  },
  {
    id: 'kling',
    label: 'Kling AI (Image & Video)',
    placeholder: 'accessKey:secretKey',
    guide: 'Copy your Access Key & Secret Key as accessKey:secretKey',
    keyUrl: 'https://app.klingai.com/global/dev/api-key',
  },
  {
    id: 'tavily',
    label: 'Tavily Web Search',
    placeholder: 'tvly-...',
    guide: 'Get a free API key for real-time web grounding',
    keyUrl: 'https://app.tavily.com/home',
  },
];

const emptySubscribe = () => () => {};

function subscribeReducedMotion(cb: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const prefersReducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () =>
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    () => false
  );
  const isDark = mounted ? resolvedTheme !== 'light' : true;

  const rawTabParam = searchParams.get('tab');
  const initialTabParam: SettingsTabId | null =
    rawTabParam === 'data' || rawTabParam === 'privacy'
      ? 'data-privacy'
      : (rawTabParam as SettingsTabId | null);
  const [selectedTab, setSelectedTab] = useState<SettingsTabId>(
    SETTINGS_TABS.some((t) => t.id === initialTabParam)
      ? initialTabParam!
      : 'general'
  );
  const [settingsSearch, setSettingsSearch] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const {
    activeModel,
    setActiveModel,
    orchestratorModel,
    setOrchestratorModel,
    ambientMotion,
    setAmbientMotion,
    reducedMotionOverride,
    setReducedMotionOverride,
    privacyMode,
    setPrivacyMode,
    demoPreviewMode,
    setDemoPreviewMode,
    connectedProviders,
    activeThreadId,
    messagesByThread,
    compressThreadContextNow,
    clearAllWorkspaceData,
    setShortcutsModalOpen,
    rateLimitedUntilByProvider,
    customProviders,
    customModels,
    liveFetchedModels,
    providerStatuses,
    liveModelsCacheHit,
    refreshModelsAndProviders,
    fetchLiveModels,
    startFeatureTour,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      setActiveModel: s.setActiveModel,
      orchestratorModel: s.orchestratorModel,
      setOrchestratorModel: s.setOrchestratorModel,
      ambientMotion: s.ambientMotion,
      setAmbientMotion: s.setAmbientMotion,
      reducedMotionOverride: s.reducedMotionOverride,
      setReducedMotionOverride: s.setReducedMotionOverride,
      privacyMode: s.privacyMode,
      setPrivacyMode: s.setPrivacyMode,
      demoPreviewMode: s.demoPreviewMode,
      setDemoPreviewMode: s.setDemoPreviewMode,
      connectedProviders: s.connectedProviders,
      activeThreadId: s.activeThreadId,
      messagesByThread: s.messagesByThread,
      compressThreadContextNow: s.compressThreadContextNow,
      clearAllWorkspaceData: s.clearAllWorkspaceData,
      setShortcutsModalOpen: s.setShortcutsModalOpen,
      rateLimitedUntilByProvider: s.rateLimitedUntilByProvider,
      customProviders: s.customProviders,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      providerStatuses: s.providerStatuses,
      liveModelsCacheHit: s.liveModelsCacheHit,
      refreshModelsAndProviders: s.refreshModelsAndProviders,
      fetchLiveModels: s.fetchLiveModels,
      startFeatureTour: s.startFeatureTour,
    }))
  );

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [fetchingLive, setFetchingLive] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, KeySummary>>({});
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, TestConnectionResult>
  >({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Custom Provider Form State
  const [providerName, setProviderName] = useState('');
  const [providerBaseUrl, setProviderBaseUrl] = useState('');
  const [providerApiKey, setProviderApiKey] = useState('');
  const [initialModelSlug, setInitialModelSlug] = useState('');
  const [initialModelName, setInitialModelName] = useState('');
  const [creatingProvider, setCreatingProvider] = useState(false);
  const [testingCustomDraft, setTestingCustomDraft] = useState(false);
  const [customDraftTestResult, setCustomDraftTestResult] =
    useState<TestConnectionResult | null>(null);

  // Per-provider inline Add Model inputs
  const [newModelSlugByProvider, setNewModelSlugByProvider] = useState<
    Record<string, string>
  >({});
  const [newModelNameByProvider, setNewModelNameByProvider] = useState<
    Record<string, string>
  >({});
  const [addingModelForProvider, setAddingModelForProvider] = useState<
    string | null
  >(null);

  const checkHealth = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/health');
      const data = (await res.json()) as HealthResponse;
      setHealth(data);
    } finally {
      setChecking(false);
    }
  };

  const handleFetchLiveModels = async () => {
    setFetchingLive(true);
    try {
      await fetchLiveModels(true);
      toast.success('Fetched live available models for your configured keys');
    } finally {
      setFetchingLive(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => res.json() as Promise<HealthResponse>)
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {});

    const loadSignedInKeys = () => {
      if (!isClerkSessionSignedIn()) return;
      fetch('/api/keys')
        .then((res) =>
          res.ok ? (res.json() as Promise<{ keys?: KeySummary[] }>) : { keys: [] }
        )
        .then((data) => {
          if (!active || !data.keys) return;
          const map: Record<string, KeySummary> = {};
          for (const item of data.keys) {
            map[item.provider] = item;
          }
          setSavedKeys(map);
        })
        .catch(() => {});

      void refreshModelsAndProviders();
      void fetchLiveModels();
    };

    loadSignedInKeys();
    const unsubAuth = subscribeClerkSessionChange((signedIn) => {
      if (signedIn && active) {
        loadSignedInKeys();
      }
    });

    return () => {
      active = false;
      unsubAuth();
    };
  }, [fetchLiveModels, refreshModelsAndProviders]);

  const handleSaveKey = async (provider: ApiKeyProvider) => {
    const rawKey = (keyInputs[provider] ?? '').trim();
    if (!rawKey) return;

    setSavingProvider(provider);
    try {
      const res = await fetch('/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey: rawKey }),
      });
      const data = (await res.json()) as { key?: KeySummary; error?: string };
      if (!res.ok || !data.key) {
        throw new Error(data.error || 'Failed to save key');
      }
      setSavedKeys((prev) => ({ ...prev, [provider]: data.key! }));
      setKeyInputs((prev) => ({ ...prev, [provider]: '' }));
      setNowMs(Date.now());
      await refreshModelsAndProviders();
      if (
        provider === 'gemini' ||
        provider === 'openai' ||
        provider === 'anthropic' ||
        provider === 'openrouter'
      ) {
        await fetchLiveModels();
      }
      toast.success(`Encrypted and saved ${provider} BYOK key`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save key');
    } finally {
      setSavingProvider(null);
    }
  };

  const handleDeleteKey = async (provider: ApiKeyProvider) => {
    setSavingProvider(provider);
    try {
      const res = await fetch(`/api/keys?provider=${provider}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        throw new Error('Failed to remove key');
      }
      setSavedKeys((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      await refreshModelsAndProviders();
      await fetchLiveModels();
      toast.success(`Removed ${provider} BYOK key`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSavingProvider(null);
    }
  };

  const handleTestProvider = async (provider: ApiKeyProvider) => {
    setTestingProvider(provider);
    setNowMs(Date.now());
    try {
      const rawApiKey = (keyInputs[provider] ?? '').trim() || undefined;
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, rawApiKey }),
      });
      const result = (await res.json()) as TestConnectionResult;
      setTestResults((prev) => ({ ...prev, [provider]: result }));
      if (result.ok) {
        toast.success(`${provider}: Connected (${result.latencyMs}ms)`);
      } else {
        toast.error(`${provider}: ${result.message}`);
      }
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Connection failed',
        },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  const handleTestCustomDraft = async () => {
    setTestingCustomDraft(true);
    setCustomDraftTestResult(null);
    try {
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'custom',
          customBaseUrl: providerBaseUrl,
          rawApiKey: providerApiKey.trim() || undefined,
          customModelSlug: initialModelSlug.trim() || 'gpt-6-luna',
        }),
      });
      const result = (await res.json()) as TestConnectionResult;
      setCustomDraftTestResult(result);
    } catch (err) {
      setCustomDraftTestResult({
        ok: false,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Test failed',
      });
    } finally {
      setTestingCustomDraft(false);
    }
  };

  const handleCreateCustomProvider = async () => {
    if (!providerName.trim() || !providerBaseUrl.trim()) return;
    setCreatingProvider(true);
    try {
      const res = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'provider',
          name: providerName.trim(),
          baseUrl: providerBaseUrl.trim(),
          apiKey: providerApiKey.trim() || undefined,
          initialModelSlug: initialModelSlug.trim() || undefined,
          initialModelName: initialModelName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to add provider');
      }
      setProviderName('');
      setProviderBaseUrl('');
      setProviderApiKey('');
      setInitialModelSlug('');
      setInitialModelName('');
      setCustomDraftTestResult(null);
      await refreshModelsAndProviders();
      toast.success('Custom OpenAI-compatible provider saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setCreatingProvider(false);
    }
  };

  const handleAddModelToProvider = async (providerId: string) => {
    const slug = (newModelSlugByProvider[providerId] ?? '').trim();
    const display = (newModelNameByProvider[providerId] ?? '').trim() || slug;
    if (!slug) return;
    setAddingModelForProvider(providerId);
    try {
      const res = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'model',
          providerId,
          modelSlug: slug,
          displayName: display,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to add model');
      setNewModelSlugByProvider((prev) => ({ ...prev, [providerId]: '' }));
      setNewModelNameByProvider((prev) => ({ ...prev, [providerId]: '' }));
      await refreshModelsAndProviders();
      toast.success(`Added model ${display}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Add model failed');
    } finally {
      setAddingModelForProvider(null);
    }
  };

  const handleDeleteCustomProvider = async (providerId: string) => {
    const res = await fetch(
      `/api/models?providerId=${encodeURIComponent(providerId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      await refreshModelsAndProviders();
      toast.success('Removed custom provider');
    }
  };

  const handleDeleteCustomModel = async (modelId: string) => {
    const res = await fetch(
      `/api/models?modelId=${encodeURIComponent(modelId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      await refreshModelsAndProviders();
      toast.success('Removed custom model');
    }
  };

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

  const chatSelectableModels = [
    ...MODEL_CATALOG.filter((m) => m.modes.includes('chat')),
    ...customModels.map((cm) => ({
      id: cm.id,
      name: cm.displayName,
      provider: cm.providerName,
    })),
  ];

  const allOrchestratorOptions = [
    ...MODEL_CATALOG.filter((m) => m.modes.includes('chat') && !m.isAutoRoute),
    ...customModels.map((cm) => ({
      id: cm.id,
      name: cm.displayName,
      provider: cm.providerName,
    })),
    ...liveFetchedModels
      .filter(
        (lm) =>
          !MODEL_CATALOG.some((m) => m.id === lm.id) &&
          !customModels.some((cm) => cm.id === lm.id)
      )
      .map((lm) => ({
        id: lm.id,
        name: lm.name,
        provider: lm.provider,
      })),
  ];
  const resolvedOrchestratorId =
    orchestratorModel || DEFAULT_ORCHESTRATOR_MODEL_ID;
  const activeOrchestratorDef = getModelById(
    resolvedOrchestratorId,
    customModels,
    liveFetchedModels
  );

  const matchingTabs = useMemo(() => {
    const q = settingsSearch.trim().toLowerCase();
    if (!q) return new Set<SettingsTabId>([selectedTab]);
    const matched = new Set<SettingsTabId>();
    for (const t of SETTINGS_TABS) {
      if (
        t.label.toLowerCase().includes(q) ||
        t.keywords.toLowerCase().includes(q)
      ) {
        matched.add(t.id);
      }
    }
    return matched.size > 0 ? matched : new Set<SettingsTabId>(SETTINGS_TABS.map((t) => t.id));
  }, [settingsSearch, selectedTab]);

  const showSection = (tabId: SettingsTabId) => matchingTabs.has(tabId);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
            CONSOLE · CONFIGURATION
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Workspace Settings &amp; BYOK
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage keys, models, prompt presets, spend budgets, privacy, and shortcuts.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            router.push('/workspace');
            startFeatureTour(0);
          }}
          className="min-h-[44px] gap-1.5 text-xs sm:min-h-[34px]"
        >
          <Compass className="size-3.5 text-[var(--accent-primary)]" />
          Replay Feature Tour
        </Button>
      </div>

      {/* Search + Navigation Tabs */}
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            value={settingsSearch}
            onChange={(e) => setSettingsSearch(e.target.value)}
            placeholder="Search settings (e.g., AES-256, budget, privacy, presets, motion)..."
            aria-label="Search settings"
            className="h-10 bg-[var(--bg-surface)] pl-9 text-xs sm:h-9"
          />
        </div>

        <nav
          role="tablist"
          aria-label="Settings sections"
          className="flex flex-wrap gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1"
        >
          {SETTINGS_TABS.map((tab) => {
            const active = selectedTab === tab.id && !settingsSearch.trim();
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setSettingsSearch('');
                  setSelectedTab(tab.id);
                }}
                className={cn(
                  'min-h-[44px] rounded-md px-3 py-1 text-xs font-medium transition-colors sm:min-h-[34px]',
                  active
                    ? 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>

      {/* GENERAL TAB: System Health & Editable Prompt Presets */}
      {showSection('general') && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Activity className="size-4 text-[var(--accent-primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">
                    System &amp; Database Health
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Live verification from <code>/api/health</code>
                  </p>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={checkHealth}
                disabled={checking}
                className="gap-1.5 border-[var(--border-hairline)] text-xs"
              >
                <RefreshCw
                  className={`size-3.5 ${checking ? 'animate-spin' : ''}`}
                />
                Re-check
              </Button>
            </div>

            {health && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-3 text-xs">
                <CheckCircle2
                  className="size-4"
                  style={{ color: 'var(--status-live)' }}
                />
                <span className="font-medium capitalize">{health.status}</span>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  db: {health.database}
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px]">
                  mode: {health.mode}
                </Badge>
                <span className="text-[var(--text-secondary)]">
                  {health.message}
                </span>
              </div>
            )}
            {connectedProviders.length === 0 && Object.keys(savedKeys).length === 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3.5 text-xs">
                <div className="max-w-lg space-y-0.5">
                  <div className="font-semibold text-[var(--text-primary)]">
                    Demo Preview Mode (Optional · Zero API Keys Configured)
                  </div>
                  <p className="text-[var(--text-secondary)]">
                    Explore streaming chat, Compare Arena, Living Canvas, and Kling
                    Studio with clearly labeled local sample responses until you add
                    a BYOK key.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={demoPreviewMode}
                  aria-label="Toggle demo preview mode"
                  onClick={() => setDemoPreviewMode(!demoPreviewMode)}
                  className={cn(
                    'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                    demoPreviewMode
                      ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                      : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block size-4 rounded-full transition-transform',
                      demoPreviewMode
                        ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                        : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                    )}
                  />
                </button>
              </div>
            )}
          </section>

          <section
            id="presets"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5"
          >
            <div className="mb-3">
              <h2 className="text-sm font-semibold">
                Prompt Presets &amp; Slash Templates
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Create reusable prompts with custom slash commands and interactive{' '}
                <code>{'{{variable}}'}</code> placeholders.
              </p>
            </div>
            <PromptPresetsManager />
          </section>
        </div>
      )}

      {/* APPEARANCE TAB */}
      {showSection('appearance') && (
        <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
          <div className="flex items-center gap-2">
            <Palette className="size-4 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-semibold">
              Appearance &amp; Ambient Motion
            </h2>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setTheme('dark');
                  syncThemePreference('dark');
                }}
                className={cn(
                  'inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px]',
                  isDark
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                )}
              >
                <Moon className="size-3.5 text-[var(--accent-primary)]" />
                <span>Obsidian Studio (Dark)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTheme('light');
                  syncThemePreference('light');
                }}
                className={cn(
                  'inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-control)] border px-3.5 py-2 text-xs font-medium transition-colors sm:min-h-[36px]',
                  !isDark
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                )}
              >
                <Sun className="size-3.5 text-[var(--accent-primary)]" />
                <span>Warm Paper (Light)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-6">
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs font-medium">
                    Ambient Background Motion
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {prefersReducedMotion
                      ? 'Paused automatically (OS prefers-reduced-motion)'
                      : 'Hairline coordinate grid behind workspace'}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ambientMotion && !prefersReducedMotion && !reducedMotionOverride}
                  aria-label="Toggle ambient background motion"
                  onClick={() => setAmbientMotion(!ambientMotion)}
                  className={cn(
                    'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                    ambientMotion && !prefersReducedMotion && !reducedMotionOverride
                      ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                      : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block size-4 rounded-full transition-transform',
                      ambientMotion && !prefersReducedMotion && !reducedMotionOverride
                        ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                        : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                    )}
                  />
                </button>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right">
                  <div className="text-xs font-medium">Reduced Motion</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    Disable animations &amp; smooth scrolling
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(reducedMotionOverride || prefersReducedMotion)}
                  aria-label="Toggle reduced motion"
                  onClick={() => setReducedMotionOverride(!reducedMotionOverride)}
                  className={cn(
                    'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                    reducedMotionOverride || prefersReducedMotion
                      ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                      : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
                  )}
                >
                  <span
                    className={cn(
                      'inline-block size-4 rounded-full transition-transform',
                      reducedMotionOverride || prefersReducedMotion
                        ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                        : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                    )}
                  />
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* MODELS TAB */}
      {showSection('models') && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-primary" />
                <h2 className="text-sm font-semibold">
                  Default Active Model &amp; Live Catalog
                </h2>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={fetchingLive}
                onClick={() => void handleFetchLiveModels()}
                className="h-7 gap-1.5 text-xs"
              >
                <RefreshCw
                  className={cn('size-3', fetchingLive && 'animate-spin')}
                />
                Fetch Live Models
              </Button>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {chatSelectableModels.map((model) => {
                const availability = resolveModelAvailabilityStatus({
                  model,
                  isOnline: true,
                  connectedProviders,
                  providerStatuses,
                  rateLimitedUntilByProvider,
                  liveFetchedModels,
                  customModels,
                  nowMs,
                });
                const isAuto = model.id === 'auto';
                const isSelectable =
                  isAuto ||
                  demoPreviewMode ||
                  availability.status === 'available';

                return (
                  <button
                    key={model.id}
                    type="button"
                    disabled={!isSelectable}
                    aria-disabled={!isSelectable}
                    title={
                      isSelectable
                        ? undefined
                        : `${availability.reason}. Add a key in Keys tab or enable Demo Preview.`
                    }
                    onClick={() => isSelectable && setActiveModel(model.id)}
                    className={cn(
                      'flex items-center justify-between rounded-xl border p-3 text-left text-sm transition-colors',
                      activeModel === model.id
                        ? 'border-primary bg-primary/5'
                        : !isSelectable
                          ? 'cursor-not-allowed border-border/60 opacity-55'
                          : 'border-border hover:bg-muted/40'
                    )}
                  >
                    <div>
                      <div className="font-medium">{model.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {model.provider} · <code>{model.id}</code>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!isAuto && (
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] uppercase"
                        >
                          {availability.status.replace('_', ' ')}
                        </Badge>
                      )}
                      {activeModel === model.id && (
                        <Badge variant="default" className="text-[10px]">
                          Active
                        </Badge>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {Object.keys(providerStatuses).length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                <span>
                  Discovery {liveModelsCacheHit ? '(5m SWR cached)' : '(live)'}:
                </span>
                {Object.values(providerStatuses).map((ps) => (
                  <span
                    key={ps.provider}
                    className="rounded border border-border px-1.5 py-0.5"
                    title={ps.error ?? `${ps.liveModelsCount} live models`}
                  >
                    {ps.provider}: {ps.status}
                  </span>
                ))}
              </div>
            )}

            {liveFetchedModels.length > 0 && (
              <div className="mt-4 rounded-xl border border-border bg-background/50 p-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Available Live Models ({liveFetchedModels.length}) — click to select
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {liveFetchedModels.slice(0, 24).map((lm) => {
                    const isSelected = activeModel === lm.id;
                    return (
                      <button
                        key={`${lm.provider}:${lm.id}`}
                        type="button"
                        onClick={() => {
                          setActiveModel(lm.id);
                          toast.success(`Switched active model to ${lm.name}`);
                        }}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors',
                          isSelected
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border hover:border-primary/60 hover:bg-muted/50'
                        )}
                      >
                        <span>{lm.id}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <section
            id="orchestrator"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-[var(--accent-primary)]" />
                <div>
                  <h2 className="text-sm font-semibold">
                    Orchestration Layer Model
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Powers Smart Auto-Route classification, summarization, Split-Compare synthesis &amp; judging.
                  </p>
                </div>
              </div>
              <Badge variant="secondary" className="font-mono text-[10px]">
                Active: {activeOrchestratorDef?.name ?? resolvedOrchestratorId}
              </Badge>
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              {RECOMMENDED_ORCHESTRATOR_MODEL_IDS.map((recId) => {
                const def = getModelById(recId);
                if (!def) return null;
                const selected = resolvedOrchestratorId === def.id;
                return (
                  <button
                    key={def.id}
                    type="button"
                    onClick={() => {
                      setOrchestratorModel(def.id);
                      toast.success(`Orchestration model set to ${def.name}`);
                    }}
                    className={cn(
                      'flex flex-col gap-1 rounded-xl border p-3 text-left transition-colors',
                      selected
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)]'
                        : 'border-border hover:bg-muted/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{def.name}</span>
                      {selected && (
                        <Badge variant="default" className="text-[9px]">
                          Selected
                        </Badge>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {def.id}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/50 p-3">
              <label
                htmlFor="orchestrator-model-select"
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                Or choose any built-in, custom, or live-discovered model:
              </label>
              <select
                id="orchestrator-model-select"
                value={resolvedOrchestratorId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setOrchestratorModel(nextId);
                  const nextDef = getModelById(
                    nextId,
                    customModels,
                    liveFetchedModels
                  );
                  toast.success(
                    `Orchestration model set to ${nextDef?.name ?? nextId}`
                  );
                }}
                className="h-8 min-w-[220px] rounded-md border border-border bg-background px-2.5 text-xs"
              >
                {allOrchestratorOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name} ({opt.provider})
                  </option>
                ))}
              </select>
            </div>
          </section>

          <section
            id="custom-models"
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5"
          >
            <div className="mb-1 flex items-center gap-2">
              <Server className="size-4 text-primary" />
              <h2 className="text-sm font-semibold">
                Custom OpenAI-Compatible Providers &amp; Models
              </h2>
            </div>
            <p className="mb-4 text-xs text-muted-foreground">
              Connect Groq, DeepSeek, Together, Fireworks, or local Ollama (
              <code>http://localhost:11434/v1</code>).
            </p>

            <div className="grid gap-3 rounded-xl border border-border bg-background/50 p-4 sm:grid-cols-2">
              <Input
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
                placeholder="Provider Name (e.g. Groq, Local Ollama)"
                className="h-8 text-xs"
              />
              <Input
                value={providerBaseUrl}
                onChange={(e) => setProviderBaseUrl(e.target.value)}
                placeholder="Base URL (e.g. https://api.groq.com/openai/v1)"
                className="h-8 font-mono text-xs"
              />
              <Input
                type="password"
                value={providerApiKey}
                onChange={(e) => setProviderApiKey(e.target.value)}
                placeholder="API Key (optional for localhost Ollama)"
                className="h-8 font-mono text-xs"
              />
              <div className="flex gap-1.5">
                <Input
                  value={initialModelSlug}
                  onChange={(e) => setInitialModelSlug(e.target.value)}
                  placeholder="Model Slug (e.g. llama-3.3-70b-versatile)"
                  className="h-8 font-mono text-xs"
                />
                <Input
                  value={initialModelName}
                  onChange={(e) => setInitialModelName(e.target.value)}
                  placeholder="Label"
                  className="h-8 w-28 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testingCustomDraft || !providerBaseUrl.trim()}
                    onClick={() => void handleTestCustomDraft()}
                    className="h-8 gap-1.5 text-xs"
                  >
                    {testingCustomDraft ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Plug className="size-3.5" />
                    )}
                    Test Connection
                  </Button>
                  {customDraftTestResult && (
                    <span
                      className={cn(
                        'text-xs',
                        customDraftTestResult.ok
                          ? 'text-emerald-500'
                          : 'text-destructive'
                      )}
                    >
                      {customDraftTestResult.ok
                        ? `Connected (${customDraftTestResult.latencyMs}ms)`
                        : customDraftTestResult.message}
                    </span>
                  )}
                </div>

                <Button
                  type="button"
                  size="sm"
                  disabled={
                    creatingProvider ||
                    !providerName.trim() ||
                    !providerBaseUrl.trim()
                  }
                  onClick={() => void handleCreateCustomProvider()}
                  className="h-8 gap-1.5 text-xs"
                >
                  {creatingProvider ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  Save Custom Provider
                </Button>
              </div>
            </div>

            {customProviders.length > 0 && (
              <div className="mt-4 space-y-3">
                {customProviders.map((cp) => (
                  <div
                    key={cp.id}
                    className="rounded-xl border border-border bg-background/40 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold">{cp.name}</span>
                          {cp.keyHint && (
                            <Badge
                              variant="secondary"
                              className="font-mono text-[10px]"
                            >
                              {cp.keyHint}
                            </Badge>
                          )}
                        </div>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {cp.baseUrl}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => void handleDeleteCustomProvider(cp.id)}
                        aria-label={`Delete ${cp.name}`}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {cp.models.map((cm) => (
                        <Badge
                          key={cm.id}
                          variant="secondary"
                          className="gap-1.5 pr-1 text-xs"
                        >
                          <span>{cm.displayName}</span>
                          <span className="font-mono text-[10px] opacity-70">
                            ({cm.modelSlug})
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomModel(cm.id)}
                            aria-label={`Remove ${cm.displayName}`}
                            className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                          >
                            ×
                          </button>
                        </Badge>
                      ))}
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <Input
                        value={newModelSlugByProvider[cp.id] ?? ''}
                        onChange={(e) =>
                          setNewModelSlugByProvider((prev) => ({
                            ...prev,
                            [cp.id]: e.target.value,
                          }))
                        }
                        placeholder="Add model slug..."
                        className="h-7 max-w-[220px] font-mono text-xs"
                      />
                      <Input
                        value={newModelNameByProvider[cp.id] ?? ''}
                        onChange={(e) =>
                          setNewModelNameByProvider((prev) => ({
                            ...prev,
                            [cp.id]: e.target.value,
                          }))
                        }
                        placeholder="Display name"
                        className="h-7 max-w-[160px] text-xs"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={
                          addingModelForProvider === cp.id ||
                          !(newModelSlugByProvider[cp.id] ?? '').trim()
                        }
                        onClick={() => void handleAddModelToProvider(cp.id)}
                        className="h-7 gap-1 px-2 text-xs"
                      >
                        <Plus className="size-3" />
                        Add Model
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* KEYS TAB WITH INLINE AES-256-GCM SECURITY EXPLANATION & LIVE STATUS */}
      {showSection('keys') && (
        <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" />
            <h2 className="text-sm font-semibold">
              BYOK Provider Vault (AES-256-GCM Encrypted)
            </h2>
          </div>

          <div
            role="note"
            className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5 text-xs"
          >
            <Lock className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">
                How your keys are protected (AES-256-GCM + Server-Only Vault)
              </div>
              <p className="text-[var(--text-secondary)]">
                Keys are sealed server-side using authenticated{' '}
                <strong>AES-256-GCM encryption</strong> with a unique 12-byte
                random IV and authentication tag before storage in Supabase
                Postgres. Plaintext keys never enter <code>localStorage</code>,
                client state, or logs — only masked hints (e.g.{' '}
                <code>sk-...8f2a</code>) are shown here.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {PROVIDERS.map((provider) => {
              const saved = savedKeys[provider.id];
              const isSaving = savingProvider === provider.id;
              const isTesting = testingProvider === provider.id;
              const testResult = testResults[provider.id];
              const isRateLimited =
                (rateLimitedUntilByProvider?.[provider.id] ?? 0) > nowMs;

              const statusBadge = isRateLimited
                ? {
                    label: 'Rate-Limited',
                    cls: 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300',
                  }
                : testResult && !testResult.ok
                  ? {
                      label: 'Invalid',
                      cls: 'border-destructive/40 bg-destructive/10 text-destructive',
                    }
                  : saved?.isValid || testResult?.ok
                    ? {
                        label: 'Valid',
                        cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
                      }
                    : {
                        label: 'Platform Fallback',
                        cls: 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]',
                      };

              return (
                <div
                  key={provider.id}
                  className="flex flex-col gap-2 rounded-xl border border-border bg-background/50 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{provider.label}</span>
                    <div className="flex items-center gap-1.5">
                      {saved?.keyHint && (
                        <Badge
                          variant="secondary"
                          className="font-mono text-[10px]"
                        >
                          {saved.keyHint}
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={cn('text-[10px]', statusBadge.cls)}
                      >
                        {statusBadge.label}
                      </Badge>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <span className="leading-snug">{provider.guide}</span>
                    <a
                      href={provider.keyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--accent-text)] hover:underline"
                    >
                      <span>Get API Key</span>
                      <ExternalLink className="size-3" />
                    </a>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Input
                      type="password"
                      value={keyInputs[provider.id] ?? ''}
                      onChange={(e) =>
                        setKeyInputs((prev) => ({
                          ...prev,
                          [provider.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        saved?.keyHint
                          ? `Stored: ${saved.keyHint}`
                          : provider.placeholder
                      }
                      aria-label={`${provider.label} API key`}
                      className="h-8 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={isSaving || !(keyInputs[provider.id] ?? '').trim()}
                      onClick={() => void handleSaveKey(provider.id)}
                      className="h-8 shrink-0 px-2.5 text-xs"
                    >
                      {isSaving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        'Save'
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isTesting}
                      onClick={() => void handleTestProvider(provider.id)}
                      aria-label={`Test Key for ${provider.label}`}
                      title={`Test ${provider.label} connection`}
                      className="h-8 shrink-0 gap-1 px-2 text-xs"
                    >
                      {isTesting ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Plug className="size-3" />
                      )}
                      <span>Test Key</span>
                    </Button>
                    {saved && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={isSaving}
                        onClick={() => void handleDeleteKey(provider.id)}
                        aria-label={`Delete ${provider.label} key`}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>

                  <p className="flex items-center gap-1 text-[10px] text-[var(--text-muted)]">
                    <Lock className="size-2.5 text-emerald-600 dark:text-emerald-400" />
                    <span>
                      AES-256-GCM encrypted &amp; server-only storage (masked immediately after save)
                    </span>
                  </p>

                  {testResult && (
                    <div
                      role="status"
                      className={cn(
                        'flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px]',
                        testResult.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : testResult.status === 'rate_limited'
                            ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                            : 'bg-destructive/10 text-destructive'
                      )}
                    >
                      {testResult.ok ? (
                        <CheckCircle2 className="size-3 shrink-0" />
                      ) : (
                        <XCircle className="size-3 shrink-0" />
                      )}
                      <span className="truncate font-medium">
                        {testResult.ok
                          ? `Valid · ${testResult.latencyMs}ms`
                          : testResult.status === 'rate_limited'
                            ? `Rate-Limited · ${testResult.message}`
                            : `Invalid · ${testResult.message}`}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* USAGE DASHBOARD TAB */}
      {showSection('usage') && (
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
          <UsageDashboardTab />
        </section>
      )}

      {/* DATA & PRIVACY TAB */}
      {showSection('data-privacy') && (
        <div className="space-y-5">
          <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-semibold">Privacy Mode &amp; Context Retention</h2>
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
              <Database className="size-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-semibold">Data Controls</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-4">
              <div>
                <div className="text-xs font-semibold">Export All Workspace Data</div>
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
      )}

      {/* SHORTCUTS TAB */}
      {showSection('shortcuts') && (
        <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Keyboard className="size-4 text-[var(--accent-primary)]" />
              <h2 className="text-sm font-semibold">Keyboard Shortcuts</h2>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShortcutsModalOpen(true)}
              className="gap-1.5 text-xs"
            >
              Open Shortcuts Sheet (?)
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              ['⌘K / Ctrl+K', 'Open Global Search & Command Palette'],
              ['?', 'Open Keyboard Shortcuts Modal'],
              ['⌘N / Ctrl+N', 'Start New Conversation'],
              ['⌘\\ / Ctrl+\\', 'Collapse / Expand Left Sidebar'],
              ['⌘F / Ctrl+F', 'Focus Full-Content Sidebar Search'],
              ['Enter / Shift+Enter', 'Send Message / Insert Newline'],
            ].map(([shortcut, desc]) => (
              <div
                key={shortcut}
                className="flex items-center justify-between rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 py-2 text-xs"
              >
                <span className="text-[var(--text-secondary)]">{desc}</span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px]">
                  {shortcut}
                </kbd>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex w-full max-w-4xl flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          Loading settings...
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
