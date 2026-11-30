'use client';

import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { MODEL_CATALOG } from '@/lib/ai/registry';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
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

export default function SettingsPage() {
  const { activeModel, setActiveModel } = useWorkspaceStore();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(false);
  const [savedKeys, setSavedKeys] = useState<Record<string, KeySummary>>({});
  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [savingProvider, setSavingProvider] = useState<string | null>(null);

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

    return () => {
      active = false;
    };
  }, []);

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
      toast.success(`Removed ${provider} BYOK key`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSavingProvider(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 p-4 sm:p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">
          Workspace Settings & BYOK
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Manage default models, inspect database health, and store AES-256-GCM
          encrypted BYOK provider keys.
        </p>
      </div>

      {/* Health Status Card */}
      <section className="rounded-2xl border border-border bg-card p-5">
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
            <RefreshCw className={`size-3.5 ${checking ? 'animate-spin' : ''}`} />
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

      {/* Default Model Selector */}
      <section className="rounded-2xl border border-border bg-card p-5">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="size-4 text-primary" />
          <h2 className="text-sm font-semibold">Default Active Model</h2>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODEL_CATALOG.filter((m) => m.modes.includes('chat')).map((model) => (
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

      {/* BYOK Provider Vault */}
      <section className="rounded-2xl border border-border bg-card p-5">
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
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
