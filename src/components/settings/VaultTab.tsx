'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  Plug,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { ApiKeyProvider } from '@/types/database';

export interface KeySummary {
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
    id: 'tavily',
    label: 'Tavily Web Search',
    placeholder: 'tvly-...',
    guide: 'Get a free API key for real-time web grounding',
    keyUrl: 'https://app.tavily.com/home',
  },
];

export interface VaultTabProps {
  savedKeys: Record<string, KeySummary>;
  onKeySaved: (provider: ApiKeyProvider, summary: KeySummary) => void;
  onKeyDeleted: (provider: ApiKeyProvider) => void;
  nowMs: number;
  onTouchNowMs: () => void;
}

export function VaultTab({
  savedKeys,
  onKeySaved,
  onKeyDeleted,
  nowMs,
  onTouchNowMs,
}: VaultTabProps) {
  const {
    rateLimitedUntilByProvider,
    refreshModelsAndProviders,
    fetchLiveModels,
  } = useWorkspaceStore(
    useShallow((s) => ({
      rateLimitedUntilByProvider: s.rateLimitedUntilByProvider,
      refreshModelsAndProviders: s.refreshModelsAndProviders,
      fetchLiveModels: s.fetchLiveModels,
    }))
  );

  const [keyInputs, setKeyInputs] = useState<Record<string, string>>({});
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, TestConnectionResult>
  >({});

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
      onKeySaved(provider, data.key);
      setKeyInputs((prev) => ({ ...prev, [provider]: '' }));
      onTouchNowMs();
      await refreshModelsAndProviders();
      if (
        provider === 'gemini' ||
        provider === 'openai' ||
        provider === 'anthropic' ||
        provider === 'openrouter'
      ) {
        await fetchLiveModels();
      }
      toast.success(`Encrypted and saved ${provider} key`);
    } catch (err) {
      const label =
        PROVIDERS.find((p) => p.id === provider)?.label ?? provider;
      const friendly = toUserFriendlyError(err, { providerName: label });
      toast.error(friendly.title, { description: friendly.description });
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
      onKeyDeleted(provider);
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[provider];
        return next;
      });
      await refreshModelsAndProviders();
      await fetchLiveModels();
      toast.success(`Removed ${provider} key`);
    } catch (err) {
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, { description: friendly.description });
    } finally {
      setSavingProvider(null);
    }
  };

  const handleTestProvider = async (provider: ApiKeyProvider) => {
    setTestingProvider(provider);
    onTouchNowMs();
    const providerLabel =
      PROVIDERS.find((p) => p.id === provider)?.label ?? provider;
    try {
      const rawApiKey = (keyInputs[provider] ?? '').trim() || undefined;
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, rawApiKey }),
      });
      const result = (await res.json()) as TestConnectionResult;
      if (result.ok) {
        setTestResults((prev) => ({ ...prev, [provider]: result }));
        toast.success(`${providerLabel}: Connected (${result.latencyMs}ms)`);
      } else {
        const friendly = toUserFriendlyError(
          {
            code:
              result.status === 'rate_limited'
                ? 'RATE_LIMITED'
                : result.status === 'invalid'
                  ? 'KEY_INVALID'
                  : undefined,
            message: result.message,
          },
          { providerName: providerLabel }
        );
        const plainMessage =
          friendly.kind === 'rate_limit'
            ? `${providerLabel} is busy right now — wait a moment and try again.`
            : friendly.kind === 'quota_exceeded'
              ? `${providerLabel} has no credits remaining — check your provider account.`
              : `Couldn't connect to ${providerLabel} — double-check your key and try again.`;
        setTestResults((prev) => ({
          ...prev,
          [provider]: {
            ...result,
            message: plainMessage,
          },
        }));
        toast.error(plainMessage);
      }
    } catch (err) {
      const friendly = toUserFriendlyError(err, {
        providerName: providerLabel,
      });
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          latencyMs: 0,
          message: friendly.description,
        },
      }));
      toast.error(friendly.title, { description: friendly.description });
    } finally {
      setTestingProvider(null);
    }
  };

  return (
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
  );
}
