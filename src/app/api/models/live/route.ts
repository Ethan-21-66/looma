import { NextResponse } from 'next/server';
import { getProviderAdapter } from '@/lib/ai/adapters';
import { hasKlingServerCredentials } from '@/lib/ai/kling';
import { requireApiContext } from '@/lib/api/auth-guard';
import { normalizeProviderError, withRequestIdHeader } from '@/lib/api/errors';
import { isUsableKey, resolveProviderApiKey } from '@/lib/ai/router';
import {
  getDecryptedUserApiKey,
  listCustomProvidersWithModels,
  listUserApiKeySummaries,
} from '@/lib/db/queries';
import { scrubSensitiveString } from '@/lib/security/sentry-scrub';
import {
  LIVE_MODELS_SWR_TTL_MS,
  type LiveDiscoveryCacheEntry,
  liveModelsCache,
} from '@/lib/server/runtime-cache';
import { scheduleAfter } from '@/lib/telemetry/tracer';
import type { LiveFetchedModel, ProviderStatusSummary } from '@/types/ai';

export const maxDuration = 60;

const DISCOVERY_PROVIDERS = [
  'gemini',
  'openai',
  'anthropic',
  'openrouter',
  'groq',
  'mistral',
  'cohere',
] as const;

type DiscoveryProvider = (typeof DISCOVERY_PROVIDERS)[number];

async function runLiveDiscovery(params: {
  userId: string;
  requestId: string;
}): Promise<LiveDiscoveryCacheEntry> {
  const [
    geminiKey,
    openaiKey,
    anthropicKey,
    openrouterKey,
    groqKey,
    mistralKey,
    cohereKey,
    customProviders,
    byokTavily,
    byokKling,
  ] = await Promise.all([
    resolveProviderApiKey('gemini', params.userId),
    resolveProviderApiKey('openai', params.userId),
    resolveProviderApiKey('anthropic', params.userId),
    resolveProviderApiKey('openrouter', params.userId),
    resolveProviderApiKey('groq', params.userId),
    resolveProviderApiKey('mistral', params.userId),
    resolveProviderApiKey('cohere', params.userId),
    listCustomProvidersWithModels(params.userId),
    getDecryptedUserApiKey(params.userId, 'tavily'),
    getDecryptedUserApiKey(params.userId, 'kling'),
  ]);

  const resolvedKeys: Record<DiscoveryProvider, { apiKey: string } | null> = {
    gemini: geminiKey && isUsableKey(geminiKey.apiKey) ? geminiKey : null,
    openai: openaiKey && isUsableKey(openaiKey.apiKey) ? openaiKey : null,
    anthropic:
      anthropicKey && isUsableKey(anthropicKey.apiKey) ? anthropicKey : null,
    openrouter:
      openrouterKey && isUsableKey(openrouterKey.apiKey) ? openrouterKey : null,
    groq: groqKey && isUsableKey(groqKey.apiKey) ? groqKey : null,
    mistral: mistralKey && isUsableKey(mistralKey.apiKey) ? mistralKey : null,
    cohere: cohereKey && isUsableKey(cohereKey.apiKey) ? cohereKey : null,
  };

  const models: LiveFetchedModel[] = [];
  const errors: string[] = [];
  const providerStatuses: Record<string, ProviderStatusSummary> = {};
  const checkedAt = new Date().toISOString();

  await Promise.all(
    DISCOVERY_PROVIDERS.map(async (provider) => {
      const key = resolvedKeys[provider];
      if (!key) {
        providerStatuses[provider] = {
          provider,
          status: 'missing_key',
          liveModelsCount: 0,
          verifiedModelIds: [],
          checkedAt,
        };
        return;
      }

      try {
        const fetched = await getProviderAdapter(provider).listModels({
          apiKey: key.apiKey,
        });
        models.push(...fetched);
        providerStatuses[provider] = {
          provider,
          status: 'available',
          liveModelsCount: fetched.length,
          verifiedModelIds: fetched.map((m) => m.id),
          checkedAt,
        };
      } catch (err) {
        const normalized = normalizeProviderError(err, {
          provider,
          requestId: params.requestId,
        });
        const status =
          normalized.code === 'KEY_INVALID'
            ? 'invalid_key'
            : normalized.code === 'RATE_LIMITED' || normalized.code === 'QUOTA_EXCEEDED'
              ? 'rate_limited'
              : 'error';
        errors.push(`${provider}: ${normalized.message}`);
        providerStatuses[provider] = {
          provider,
          status,
          liveModelsCount: 0,
          verifiedModelIds: [],
          error: normalized.message,
          checkedAt,
        };
      }
    })
  );

  // Add non-chat provider readiness summaries cleanly
  const enabledCustom = customProviders.flatMap((p) => p.models).filter((m) => m.isEnabled);
  providerStatuses.custom = {
    provider: 'custom',
    status: enabledCustom.length > 0 ? 'available' : 'missing_key',
    liveModelsCount: enabledCustom.length,
    verifiedModelIds: enabledCustom.map((m) => m.id),
    checkedAt,
  };

  const hasKling = hasKlingServerCredentials(byokKling);
  providerStatuses.kling = {
    provider: 'kling',
    status: hasKling ? 'available' : 'missing_key',
    liveModelsCount: hasKling ? 1 : 0,
    verifiedModelIds: hasKling ? ['kling-v1.6'] : [],
    checkedAt,
  };
  void byokTavily;

  const deduped = new Map<string, LiveFetchedModel>();
  for (const m of models) {
    if (!deduped.has(`${m.provider}:${m.id}`)) {
      deduped.set(`${m.provider}:${m.id}`, m);
    }
  }

  const hasLiveKeys = DISCOVERY_PROVIDERS.some((p) => Boolean(resolvedKeys[p]));

  return {
    models: Array.from(deduped.values()),
    liveKeyUsed: hasLiveKeys,
    errors: errors.map((msg) => scrubSensitiveString(msg)),
    providerStatuses,
    fetchedAt: checkedAt,
    expiresAtMs: Date.now() + LIVE_MODELS_SWR_TTL_MS,
  };
}

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }

  const url = req ? new URL(req.url) : null;
  const forceRefresh =
    url?.searchParams.get('refresh') === '1' ||
    url?.searchParams.get('bypassCache') === '1';

  const keySummaries = await listUserApiKeySummaries(ctx.userId);
  const envFingerprint = DISCOVERY_PROVIDERS.map((p) => {
    const hasEnv = Boolean(
      p === 'gemini'
        ? isUsableKey(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY)
        : p === 'openai'
          ? isUsableKey(process.env.OPENAI_API_KEY)
          : p === 'anthropic'
            ? isUsableKey(process.env.ANTHROPIC_API_KEY)
            : p === 'openrouter'
              ? isUsableKey(process.env.OPENROUTER_API_KEY)
              : p === 'groq'
                ? isUsableKey(process.env.GROQ_API_KEY)
                : p === 'mistral'
                  ? isUsableKey(process.env.MISTRAL_API_KEY)
                  : isUsableKey(process.env.COHERE_API_KEY)
    );
    const byok = keySummaries.find((k) => k.provider === p);
    return `${p}:${hasEnv ? 'e' : '0'}:${byok?.keyVersion ?? 0}:${byok?.updatedAt ?? ''}`;
  }).join('|');
  const cacheKey = `${ctx.userId}:${envFingerprint}`;

  const cached = !forceRefresh ? liveModelsCache.get(cacheKey) : undefined;
  const now = Date.now();

  if (cached) {
    const isFresh = now < cached.expiresAtMs;
    if (!isFresh) {
      scheduleAfter(async () => {
        const refreshed = await runLiveDiscovery({
          userId: ctx.userId,
          requestId: ctx.requestId,
        });
        liveModelsCache.set(cacheKey, refreshed);
      });
    }

    return withRequestIdHeader(
      NextResponse.json(
        {
          models: cached.models,
          liveKeyUsed: cached.liveKeyUsed,
          errors: cached.errors,
          providerStatuses: cached.providerStatuses,
          fetchedAt: cached.fetchedAt,
          cacheHit: true,
          stale: !isFresh,
        },
        {
          headers: {
            'Cache-Control': 'private, max-age=60, stale-while-revalidate=240',
          },
        }
      ),
      ctx.requestId
    );
  }

  const fresh = await runLiveDiscovery({
    userId: ctx.userId,
    requestId: ctx.requestId,
  });
  liveModelsCache.set(cacheKey, fresh);

  return withRequestIdHeader(
    NextResponse.json(
      {
        models: fresh.models,
        liveKeyUsed: fresh.liveKeyUsed,
        errors: fresh.errors,
        providerStatuses: fresh.providerStatuses,
        fetchedAt: fresh.fetchedAt,
        cacheHit: false,
        stale: false,
      },
      {
        headers: {
          'Cache-Control': forceRefresh
            ? 'no-store'
            : 'private, max-age=60, stale-while-revalidate=240',
        },
      }
    ),
    ctx.requestId
  );
}
