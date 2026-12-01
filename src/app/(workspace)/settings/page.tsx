'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  CheckCircle2,
  Compass,
  KeyRound,
  Loader2,
  Palette,
  Plug,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { MODEL_CATALOG } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { AppearanceAccent } from '@/types/ai';
import type { ApiKeyProvider } from '@/types/database';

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
  latencyMs: number;
  message: string;
}

const PROVIDERS: Array<{
  id: ApiKeyProvider;
  label: string;
  placeholder: string;
}> = [
  { id: 'gemini', label: 'Google Gemini', placeholder: 'AIzaSy...' },
  { id: 'anthropic', label: 'Anthropic Claude', placeholder: 'sk-ant-...' },
  { id: 'openai', label: 'OpenAI', placeholder: 'sk-...' },
  { id: 'openrouter', label: 'OpenRouter', placeholder: 'sk-or-...' },
  { id: 'kling', label: 'Kling AI', placeholder: 'accessKey:secretKey' },
  { id: 'tavily', label: 'Tavily Search', placeholder: 'tvly-...' },
];

const ACCENT_OPTIONS: Array<{
  id: AppearanceAccent;
  label: string;
  swatch: string;
}> = [
  { id: 'indigo-nebula', label: 'Indigo Nebula', swatch: '#6366f1' },
  { id: 'emerald-matrix', label: 'Emerald Matrix', swatch: '#10b981' },
  { id: 'sunset-amber', label: 'Sunset Amber', swatch: '#f59e0b' },
  { id: 'monochrome-pro', label: 'Monochrome Pro', swatch: '#64748b' },
];

export default function SettingsPage() {
  const router = useRouter();
  const {
    activeModel,
    setActiveModel,
    ambientMotion,
    setAmbientMotion,
    accentPreset,
    setAccentPreset,
    customProviders,
    customModels,
    refreshModelsAndProviders,
    startFeatureTour,
  } = useWorkspaceStore();

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, KeySummary>>({});
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, TestConnectionResult>
  >({});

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

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => res.json() as Promise<HealthResponse>)
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {});

    fetch('/api/keys')
      .then((res) => res.json() as Promise<{ keys?: KeySummary[] }>)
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

    return () => {
      active = false;
    };
  }, [refreshModelsAndProviders]);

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
      await refreshModelsAndProviders();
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
      toast.success(`Removed ${provider} BYOK key`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSavingProvider(null);
    }
  };

  const handleTestProvider = async (provider: ApiKeyProvider) => {
    setTestingProvider(provider);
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
          customModelSlug: initialModelSlug.trim() || 'gpt-4o-mini',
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

  const chatSelectableModels = [
    ...MODEL_CATALOG.filter((m) => m.modes.includes('chat')),
    ...customModels.map((cm) => ({
      id: cm.id,
      name: cm.displayName,
      provider: cm.providerName,
    })),
  ];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">
            Workspace Settings & BYOK
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage default models, custom endpoints, appearance, and AES-256-GCM
            encrypted BYOK keys.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            router.push('/');
            startFeatureTour(0);
          }}
          className="gap-1.5 text-xs"
        >
          <Compass className="size-3.5 text-primary" />
          Replay Feature Tour
        </Button>
      </div>

      {/* Health Status Card */}
      <section className="rounded-2xl border border-border bg-card/85 p-5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Activity className="size-4 text-primary" />
            <div>
              <h2 className="text-sm font-semibold">System & Database Health</h2>
              <p className="text-xs text-muted-foreground">
                Live verification from <code>/api/health</code>
              </p>
            </div>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={checkHealth}
            disabled={checking}
            className="gap-1.5 text-xs"
          >
            <RefreshCw
              className={`size-3.5 ${checking ? 'animate-spin' : ''}`}
            />
            Re-check
          </Button>
        </div>

        {health && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background/60 p-3 text-xs">
            <CheckCircle2 className="size-4 text-emerald-500" />
            <span className="font-medium capitalize">{health.status}</span>
            <Badge variant="secondary" className="font-mono text-[10px]">
              db: {health.database}
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px]">
              mode: {health.mode}
            </Badge>
            <span className="text-muted-foreground">{health.message}</span>
          </div>
        )}
      </section>

      {/* Appearance & Ambient Motion */}
      <section className="rounded-2xl border border-border bg-card/85 p-5 backdrop-blur-md">
        <div className="mb-3 flex items-center gap-2">
          <Palette className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">Appearance & Ambient Motion</h2>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {ACCENT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => setAccentPreset(option.id)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all',
                  accentPreset === option.id
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background/50 text-muted-foreground hover:text-foreground'
                )}
              >
                <span
                  className="size-3 rounded-full"
                  style={{ backgroundColor: option.swatch }}
                />
                <span>{option.label}</span>
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant={ambientMotion ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setAmbientMotion(!ambientMotion)}
            className="gap-1.5 text-xs"
          >
            <Sparkles className="size-3.5 text-primary" />
            Ambient Motion: {ambientMotion ? 'On' : 'Off'}
          </Button>
        </div>
      </section>

      {/* Default Model Selector */}
      <section className="rounded-2xl border border-border bg-card/85 p-5 backdrop-blur-md">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">Default Active Model</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {chatSelectableModels.map((model) => (
            <button
              key={model.id}
              type="button"
              onClick={() => setActiveModel(model.id)}
              className={`flex items-center justify-between rounded-xl border p-3 text-left text-sm transition-colors ${
                activeModel === model.id
                  ? 'border-primary bg-primary/5'
                  : 'border-border hover:bg-muted/40'
              }`}
            >
              <div>
                <div className="font-medium">{model.name}</div>
                <div className="text-xs text-muted-foreground">
                  {model.provider}
                </div>
              </div>
              {activeModel === model.id && (
                <Badge variant="default" className="text-[10px]">
                  Active
                </Badge>
              )}
            </button>
          ))}
        </div>
      </section>

      {/* BYOK Provider Vault with 1-Click Test Connection */}
      <section className="rounded-2xl border border-border bg-card/85 p-5 backdrop-blur-md">
        <div className="mb-3 flex items-center gap-2">
          <KeyRound className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">
            BYOK Provider Vault (AES-256-GCM)
          </h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {PROVIDERS.map((provider) => {
            const saved = savedKeys[provider.id];
            const isSaving = savingProvider === provider.id;
            const isTesting = testingProvider === provider.id;
            const testResult = testResults[provider.id];

            return (
              <div
                key={provider.id}
                className="flex flex-col gap-2.5 rounded-xl border border-border bg-background/50 p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">{provider.label}</span>
                  {saved ? (
                    <Badge
                      variant="secondary"
                      className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400"
                    >
                      BYOK {saved.keyHint}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px]">
                      Platform Fallback
                    </Badge>
                  )}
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
                    placeholder={provider.placeholder}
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
                    title={`Test ${provider.label} connection`}
                    className="h-8 shrink-0 gap-1 px-2 text-xs"
                  >
                    {isTesting ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Plug className="size-3" />
                    )}
                    <span>Test</span>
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

                {testResult && (
                  <div
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px]',
                      testResult.ok
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                        : 'bg-destructive/10 text-destructive'
                    )}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="size-3 shrink-0" />
                    ) : (
                      <XCircle className="size-3 shrink-0" />
                    )}
                    <span className="truncate">
                      {testResult.ok
                        ? `Connected (${testResult.latencyMs}ms)`
                        : testResult.message}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Custom OpenAI-Compatible Providers & Models Builder */}
      <section
        id="custom-models"
        className="rounded-2xl border border-border bg-card/85 p-5 backdrop-blur-md"
      >
        <div className="mb-1 flex items-center gap-2">
          <Server className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">
            Custom OpenAI-Compatible Providers & Models
          </h2>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          Connect Groq, DeepSeek, Together, Fireworks, OpenRouter custom slugs,
          or local Ollama (<code>http://localhost:11434/v1</code>).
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
                        <Badge variant="secondary" className="font-mono text-[10px]">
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
  );
}
