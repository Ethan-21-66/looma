import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ANTHROPIC_API_VERSION,
  clampGroqTemperature,
  createGroqSanitizingFetch,
  getProviderAdapter,
  OPENAI_COMPATIBLE_BASE_URLS,
  sanitizeGroqRequestPayload,
} from '@/lib/ai/adapters';
import { validateKlingCredentials } from '@/lib/ai/kling';
import {
  calculateCostUsd,
  formatCostUsd,
  getModelById,
  normalizeModelId,
} from '@/lib/ai/registry';
import { resetMockDbForTests } from '@/lib/db/queries';
import { clearAllRuntimeCaches } from '@/lib/server/runtime-cache';

const mockAuth = vi.fn();

vi.mock('@clerk/nextjs/server', () => ({
  auth: () => mockAuth(),
}));

import { GET as getLiveModels } from '@/app/api/models/live/route';

describe('Phase 2 Unified Provider Adapters, Tiered Pricing, Live Discovery & Normalization', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDbForTests();
    clearAllRuntimeCaches();
    vi.stubEnv('SUPABASE_MOCK_MODE', 'true');
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.MISTRAL_API_KEY;
    delete process.env.COHERE_API_KEY;
    delete process.env.KLING_ACCESS_KEY;
    delete process.env.KLING_SECRET_KEY;
    mockAuth.mockResolvedValue({ userId: 'user_phase2_test' });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('exposes unified adapters with listModels, validateKey, stream, complete, normalizeError, extractUsage', () => {
    for (const provider of [
      'gemini',
      'openai',
      'anthropic',
      'openrouter',
      'groq',
      'mistral',
      'cohere',
      'custom',
    ] as const) {
      const adapter = getProviderAdapter(provider);
      expect(typeof adapter.listModels).toBe('function');
      expect(typeof adapter.validateKey).toBe('function');
      expect(typeof adapter.stream).toBe('function');
      expect(typeof adapter.complete).toBe('function');
      expect(typeof adapter.normalizeError).toBe('function');
      expect(typeof adapter.extractUsage).toBe('function');
    }
    expect(OPENAI_COMPATIBLE_BASE_URLS.groq).toBe('https://api.groq.com/openai/v1');
    expect(OPENAI_COMPATIBLE_BASE_URLS.mistral).toBe('https://api.mistral.ai/v1');
    expect(OPENAI_COMPATIBLE_BASE_URLS.cohere).toBe('https://api.cohere.ai/compatibility/v1');
    expect(OPENAI_COMPATIBLE_BASE_URLS.openrouter).toBe('https://openrouter.ai/api/v1');
    expect(ANTHROPIC_API_VERSION).toBe('2026-10-21');
    expect(getModelById('gemini-3.5-flash')).toBeDefined();
    expect(normalizeModelId('openrouter/deepseek/deepseek-r1')).toBe(
      'deepseek/deepseek-v4-pro'
    );
  });

  it('sanitizes Groq requests by stripping unsupported params, message.name, and zero temperature', async () => {
    expect(clampGroqTemperature(0)).toBe(0.01);
    expect(clampGroqTemperature(0.7)).toBe(0.7);
    expect(clampGroqTemperature(undefined)).toBeUndefined();

    const cleaned = sanitizeGroqRequestPayload({
      model: 'openai/gpt-oss-120b',
      temperature: 0,
      logprobs: true,
      logit_bias: { '123': 5 },
      top_logprobs: 3,
      messages: [
        { role: 'user', name: 'alice', content: 'hi' },
        { role: 'assistant', content: 'hello' },
      ],
    });
    expect(cleaned).not.toHaveProperty('logprobs');
    expect(cleaned).not.toHaveProperty('logit_bias');
    expect(cleaned).not.toHaveProperty('top_logprobs');
    expect(cleaned.temperature).toBe(0.01);
    expect(cleaned.messages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ]);

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{}', { status: 200 })
    );
    const groqFetch = createGroqSanitizingFetch();
    await groqFetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        temperature: 0,
        logprobs: true,
        messages: [{ role: 'user', name: 'tester', content: 'ping' }],
      }),
    });
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body));
    expect(sentBody.temperature).toBe(0.01);
    expect(sentBody.logprobs).toBeUndefined();
    expect(sentBody.messages[0]).toEqual({ role: 'user', content: 'ping' });
  });

  it('sends anthropic-version 2026-10-21 on Anthropic live model discovery', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            { id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' },
            { id: 'claude-fable-5-2', display_name: 'Claude Fable 5.2' },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const models = await getProviderAdapter('anthropic').listModels({
      apiKey: 'sk-ant-test-key',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    expect((init?.headers as Record<string, string>)['anthropic-version']).toBe(
      '2026-10-21'
    );
    expect(models.map((m) => m.id)).toEqual([
      'claude-sonnet-5-5',
      'claude-fable-5-2',
    ]);
  });

  it('computes tiered long-context pricing and returns null ("n/a") for unknown models', () => {
    // OpenAI GPT-6.2 Astra standard <= 272K vs tiered > 272K
    const stdCost = calculateCostUsd('gpt-6.2-astra', 100_000, 10_000)!;
    const highTierCost = calculateCostUsd('gpt-6.2-astra', 300_000, 10_000)!;
    expect(stdCost).toBeCloseTo(0.49, 4);
    expect(highTierCost).toBeGreaterThan(2.0);

    // Claude Haiku 5.5 > 100K threshold
    const haikuStd = calculateCostUsd('claude-haiku-5-5', 50_000, 5_000)!;
    const haikuTier = calculateCostUsd('claude-haiku-5-5', 150_000, 5_000)!;
    expect(haikuTier / 3).toBeGreaterThan(haikuStd);

    // Unknown model returns null and formats as "n/a"
    const unknown = calculateCostUsd('totally-unknown-model', 1000, 500);
    expect(unknown).toBeNull();
    expect(formatCostUsd(unknown)).toBe('n/a');
  });

  it('returns empty live models + honest missing_key statuses when keyless, and caches live discovery for 5m SWR with ?refresh=1 bypass', async () => {
    // Keyless: NEVER spoofs MODEL_CATALOG
    const keylessRes = await getLiveModels(
      new Request('http://localhost/api/models/live')
    );
    expect(keylessRes.status).toBe(200);
    const keylessJson = await keylessRes.json();
    expect(keylessJson.models).toEqual([]);
    expect(keylessJson.liveKeyUsed).toBe(false);
    expect(keylessJson.providerStatuses.gemini.status).toBe('missing_key');
    expect(keylessJson.providerStatuses.anthropic.status).toBe('missing_key');

    // Configure OpenAI key and test SWR cache + refresh=1 bypass
    vi.stubEnv('OPENAI_API_KEY', 'sk-openai-live-test-key-1234');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [{ id: 'gpt-6.2-sol' }, { id: 'gpt-6-luna' }, { id: 'text-embedding-3-large' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const firstLive = await (
      await getLiveModels(new Request('http://localhost/api/models/live'))
    ).json();
    expect(firstLive.liveKeyUsed).toBe(true);
    expect(firstLive.cacheHit).toBe(false);
    expect(firstLive.models.map((m: { id: string }) => m.id)).toEqual([
      'gpt-6.2-sol',
      'gpt-6-luna',
    ]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const cachedLive = await (
      await getLiveModels(new Request('http://localhost/api/models/live'))
    ).json();
    expect(cachedLive.cacheHit).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const refreshedLive = await (
      await getLiveModels(new Request('http://localhost/api/models/live?refresh=1'))
    ).json();
    expect(refreshedLive.cacheHit).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('validates Kling JWT credentials against live API rather than checking string presence alone', async () => {
    const missing = await validateKlingCredentials({ rawApiKey: 'only-access-key' });
    expect(missing.ok).toBe(false);
    expect(missing.status).toBe('invalid');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('{}', { status: 401 })
    );
    const rejected = await validateKlingCredentials({
      rawApiKey: 'ak-test-123:sk-test-456',
    });
    expect(rejected.ok).toBe(false);
    expect(rejected.status).toBe('invalid');
    expect(rejected.message).toContain('401');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [] }), { status: 200 })
    );
    const accepted = await validateKlingCredentials({
      rawApiKey: 'ak-test-123:sk-test-456',
    });
    expect(accepted.ok).toBe(true);
    expect(accepted.status).toBe('valid');

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 0, data: [] }), { status: 200 })
    );
    const bearerAccepted = await validateKlingCredentials({
      rawApiKey: 'api-key-kling-test-single-bearer-token',
    });
    expect(bearerAccepted.ok).toBe(true);
    expect(bearerAccepted.status).toBe('valid');
  });

  it('normalizes retired model slugs idempotently in 0009 SQL migration', () => {
    const sqlPath = path.join(
      process.cwd(),
      'supabase/migrations/0009_phase2_model_normalization_keys.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    expect(sql).toContain("UPDATE public.profiles");
    expect(sql).toContain("UPDATE public.threads");
    expect(sql).toContain("UPDATE public.messages");
    expect(sql).toContain("UPDATE public.prompt_presets");
    expect(sql).toContain("'gemini-4-argon'");
    expect(sql).toContain("'gemini-2.5-pro'");
    expect(sql).toContain('ROLLBACK NOTES');
  });
});
