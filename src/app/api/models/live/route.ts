import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { isRetiredModelId, MODEL_CATALOG } from '@/lib/ai/registry';
import { isUsableKey, resolveProviderApiKey } from '@/lib/ai/router';
import { isSupabaseMockMode } from '@/lib/db/env';
import { scrubSensitiveString } from '@/lib/security/sentry-scrub';
import type { LiveFetchedModel } from '@/types/ai';

function isChatOpenAiSlug(id: string): boolean {
  if (!id || isRetiredModelId(id)) return false;
  if (
    /embedding|tts|whisper|dall-e|moderation|realtime|transcribe|audio|search|image/i.test(
      id
    )
  ) {
    return false;
  }
  return /^(gpt-|o1|o3|o4|chatgpt-)/i.test(id);
}

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  const [geminiKey, openaiKey, anthropicKey, openrouterKey] = await Promise.all([
    resolveProviderApiKey('gemini', effectiveUserId),
    resolveProviderApiKey('openai', effectiveUserId),
    resolveProviderApiKey('anthropic', effectiveUserId),
    resolveProviderApiKey('openrouter', effectiveUserId),
  ]);

  const models: LiveFetchedModel[] = [];
  const errors: string[] = [];

  await Promise.all([
    geminiKey && isUsableKey(geminiKey.apiKey)
      ? (async () => {
          try {
            const res = await fetch(
              'https://generativelanguage.googleapis.com/v1beta/models',
              {
                headers: { 'x-goog-api-key': geminiKey.apiKey },
                signal: AbortSignal.timeout(8000),
              }
            );
            if (!res.ok) {
              errors.push(`Gemini models API returned HTTP ${res.status}`);
              return;
            }
            const json = (await res.json()) as {
              models?: Array<{
                name?: string;
                displayName?: string;
                inputTokenLimit?: number;
                supportedGenerationMethods?: string[];
              }>;
            };
            for (const item of json.models ?? []) {
              const id = (item.name ?? '').replace(/^models\//, '');
              const supportsChat = item.supportedGenerationMethods?.includes(
                'generateContent'
              );
              if (
                !id ||
                !supportsChat ||
                isRetiredModelId(id) ||
                id.includes('embedding') ||
                id.includes('aqa') ||
                id.includes('imagen') ||
                id.includes('veo')
              ) {
                continue;
              }
              models.push({
                id,
                name: item.displayName || id,
                provider: 'gemini',
                contextWindow: item.inputTokenLimit ?? 1_000_000,
              });
            }
          } catch (err) {
            errors.push(
              `Gemini fetch failed: ${err instanceof Error ? err.message : 'network error'}`
            );
          }
        })()
      : Promise.resolve(),

    openaiKey && isUsableKey(openaiKey.apiKey)
      ? (async () => {
          try {
            const res = await fetch('https://api.openai.com/v1/models', {
              headers: {
                Authorization: `Bearer ${openaiKey.apiKey}`,
              },
              signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) {
              errors.push(`OpenAI models API returned HTTP ${res.status}`);
              return;
            }
            const json = (await res.json()) as {
              data?: Array<{ id?: string }>;
            };
            for (const item of json.data ?? []) {
              const id = item.id ?? '';
              if (!isChatOpenAiSlug(id)) continue;
              models.push({
                id,
                name: id,
                provider: 'openai',
                contextWindow: id.includes('gpt-6') ? 400_000 : 128_000,
              });
            }
          } catch (err) {
            errors.push(
              `OpenAI fetch failed: ${err instanceof Error ? err.message : 'network error'}`
            );
          }
        })()
      : Promise.resolve(),

    anthropicKey && isUsableKey(anthropicKey.apiKey)
      ? (async () => {
          try {
            const res = await fetch('https://api.anthropic.com/v1/models', {
              headers: {
                'x-api-key': anthropicKey.apiKey,
                'anthropic-version': '2023-06-01',
              },
              signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) {
              errors.push(`Anthropic models API returned HTTP ${res.status}`);
              return;
            }
            const json = (await res.json()) as {
              data?: Array<{
                id?: string;
                display_name?: string;
              }>;
            };
            for (const item of json.data ?? []) {
              const id = item.id ?? '';
              if (!id || isRetiredModelId(id)) continue;
              models.push({
                id,
                name: item.display_name || id,
                provider: 'anthropic',
                contextWindow: 200_000,
              });
            }
          } catch (err) {
            errors.push(
              `Anthropic fetch failed: ${err instanceof Error ? err.message : 'network error'}`
            );
          }
        })()
      : Promise.resolve(),

    openrouterKey && isUsableKey(openrouterKey.apiKey)
      ? (async () => {
          try {
            const res = await fetch('https://openrouter.ai/api/v1/models', {
              headers: {
                Authorization: `Bearer ${openrouterKey.apiKey}`,
              },
              signal: AbortSignal.timeout(8000),
            });
            if (!res.ok) {
              errors.push(`OpenRouter models API returned HTTP ${res.status}`);
              return;
            }
            const json = (await res.json()) as {
              data?: Array<{
                id?: string;
                name?: string;
                context_length?: number;
              }>;
            };
            for (const item of (json.data ?? []).slice(0, 25)) {
              const id = item.id ?? '';
              if (!id || isRetiredModelId(id)) continue;
              models.push({
                id,
                name: item.name || id,
                provider: 'openrouter',
                contextWindow: item.context_length ?? 128_000,
              });
            }
          } catch (err) {
            errors.push(
              `OpenRouter fetch failed: ${err instanceof Error ? err.message : 'network error'}`
            );
          }
        })()
      : Promise.resolve(),
  ]);

  const hasLiveKeys = Boolean(
    (geminiKey && isUsableKey(geminiKey.apiKey)) ||
      (openaiKey && isUsableKey(openaiKey.apiKey)) ||
      (anthropicKey && isUsableKey(anthropicKey.apiKey)) ||
      (openrouterKey && isUsableKey(openrouterKey.apiKey))
  );

  // Deduplicate keeping first seen entry per id
  const deduped = new Map<string, LiveFetchedModel>();
  for (const m of models) {
    if (!deduped.has(m.id)) {
      deduped.set(m.id, m);
    }
  }

  if (deduped.size === 0 && !hasLiveKeys) {
    for (const m of MODEL_CATALOG.filter(
      (item) =>
        !item.isAutoRoute &&
        (item.provider === 'gemini' ||
          item.provider === 'openai' ||
          item.provider === 'anthropic' ||
          item.provider === 'openrouter')
    )) {
      deduped.set(m.id, {
        id: m.id,
        name: m.name,
        provider: m.provider as LiveFetchedModel['provider'],
        contextWindow: m.contextWindow,
      });
    }
  }

  return NextResponse.json(
    {
      models: Array.from(deduped.values()),
      liveKeyUsed: hasLiveKeys,
      errors: errors.map((msg) => scrubSensitiveString(msg)),
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
