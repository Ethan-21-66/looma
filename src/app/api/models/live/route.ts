import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { MODEL_CATALOG } from '@/lib/ai/registry';
import { isUsableKey, resolveProviderApiKey } from '@/lib/ai/router';
import { isSupabaseMockMode } from '@/lib/db/env';
import type { LiveFetchedModel } from '@/types/ai';

const RETIRED_SLUGS = new Set([
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-001',
  'gemini-2.0-flash-lite',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
  'gemini-1.5-flash-latest',
  'gemini-pro',
  'gemini-1.0-pro',
]);

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';

  const [geminiKey, openrouterKey] = await Promise.all([
    resolveProviderApiKey('gemini', effectiveUserId),
    resolveProviderApiKey('openrouter', effectiveUserId),
  ]);

  const models: LiveFetchedModel[] = [];
  const errors: string[] = [];

  if (geminiKey && isUsableKey(geminiKey.apiKey)) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(geminiKey.apiKey)}`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) {
        errors.push(`Gemini models API returned HTTP ${res.status}`);
      } else {
        const json = (await res.json()) as {
          models?: Array<{
            name?: string;
            displayName?: string;
            inputTokenLimit?: number;
            supportedGenerationMethods?: string[];
          }>;
        };
        for (const item of json.models ?? []) {
          const rawName = item.name ?? '';
          const id = rawName.replace(/^models\//, '');
          const supportsChat = item.supportedGenerationMethods?.includes(
            'generateContent'
          );
          if (
            !id ||
            !supportsChat ||
            RETIRED_SLUGS.has(id) ||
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
      }
    } catch (err) {
      errors.push(
        `Gemini fetch failed: ${err instanceof Error ? err.message : 'network error'}`
      );
    }
  }

  if (openrouterKey && isUsableKey(openrouterKey.apiKey)) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/models', {
        headers: {
          Authorization: `Bearer ${openrouterKey.apiKey}`,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        errors.push(`OpenRouter models API returned HTTP ${res.status}`);
      } else {
        const json = (await res.json()) as {
          data?: Array<{
            id?: string;
            name?: string;
            context_length?: number;
          }>;
        };
        for (const item of (json.data ?? []).slice(0, 20)) {
          if (!item.id) continue;
          models.push({
            id: item.id,
            name: item.name || item.id,
            provider: 'openrouter',
            contextWindow: item.context_length ?? 128_000,
          });
        }
      }
    } catch (err) {
      errors.push(
        `OpenRouter fetch failed: ${err instanceof Error ? err.message : 'network error'}`
      );
    }
  }

  // Fallback to active built-in Gemini catalog when no live keys are saved in local dev
  const hasLiveKeys = Boolean(
    (geminiKey && isUsableKey(geminiKey.apiKey)) ||
      (openrouterKey && isUsableKey(openrouterKey.apiKey))
  );

  if (models.length === 0 && !hasLiveKeys) {
    for (const m of MODEL_CATALOG.filter(
      (item) =>
        !item.isAutoRoute &&
        (item.provider === 'gemini' || item.provider === 'openrouter')
    )) {
      models.push({
        id: m.id,
        name: m.name,
        provider: m.provider === 'gemini' ? 'gemini' : 'openrouter',
        contextWindow: m.contextWindow,
      });
    }
  }

  return NextResponse.json(
    {
      models,
      liveKeyUsed: hasLiveKeys,
      errors,
    },
    {
      headers: {
        'Cache-Control': 'private, max-age=10, stale-while-revalidate=30',
      },
    }
  );
}
