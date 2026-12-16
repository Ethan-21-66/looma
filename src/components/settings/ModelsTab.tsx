'use client';

import { useState } from 'react';
import {
  Loader2,
  Plug,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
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
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface TestConnectionResult {
  ok: boolean;
  status?: 'valid' | 'invalid' | 'rate_limited';
  latencyMs: number;
  message: string;
}

export interface ModelsTabProps {
  nowMs: number;
}

export function ModelsTab({ nowMs }: ModelsTabProps) {
  const {
    activeModel,
    setActiveModel,
    orchestratorModel,
    setOrchestratorModel,
    demoPreviewMode,
    connectedProviders,
    rateLimitedUntilByProvider,
    customProviders,
    customModels,
    liveFetchedModels,
    providerStatuses,
    liveModelsCacheHit,
    refreshModelsAndProviders,
    fetchLiveModels,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      setActiveModel: s.setActiveModel,
      orchestratorModel: s.orchestratorModel,
      setOrchestratorModel: s.setOrchestratorModel,
      demoPreviewMode: s.demoPreviewMode,
      connectedProviders: s.connectedProviders,
      rateLimitedUntilByProvider: s.rateLimitedUntilByProvider,
      customProviders: s.customProviders,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      providerStatuses: s.providerStatuses,
      liveModelsCacheHit: s.liveModelsCacheHit,
      refreshModelsAndProviders: s.refreshModelsAndProviders,
      fetchLiveModels: s.fetchLiveModels,
    }))
  );

  const [fetchingLive, setFetchingLive] = useState(false);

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

  const handleFetchLiveModels = async () => {
    setFetchingLive(true);
    try {
      await fetchLiveModels(true);
      toast.success('Fetched live available models for your configured keys');
    } finally {
      setFetchingLive(false);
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
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, { description: friendly.description });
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
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, { description: friendly.description });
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

  return (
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
  );
}
