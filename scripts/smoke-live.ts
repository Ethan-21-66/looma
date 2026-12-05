/**
 * Looma Live Model & Health Smoke Verification Script
 *
 * Usage:
 *   node scripts/smoke-live.ts
 *   node scripts/smoke-live.ts --base-url https://preview-url.vercel.app
 *
 * Minimal-cost (1-token max_tokens) verification across every model in MODEL_CATALOG.
 * Explicitly skips keyless providers with `⚪ NEEDS KEY` without failing.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createJiti } from 'jiti';

type ProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'cohere'
  | 'kling'
  | 'custom';

interface CatalogModel {
  id: string;
  name: string;
  provider: ProviderId;
  isAutoRoute?: boolean;
  modes: string[];
}

interface TruthRow {
  model_id: string;
  provider: string;
  key_source: string;
  live_discovery: string;
  streaming_ok: string;
  usage_returned: string;
  ttft_ms: string;
  grade: string;
}

const PLACEHOLDER_MARKERS = ['...', 'your-', 'placeholder', 'replace_me', '[SENSITIVE]'];

function loadEnvLocalIfPresent(rootDir: string): void {
  const envPath = path.join(rootDir, '.env.local');
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function isUsableKey(value: string | undefined): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 8) return false;
  return !PLACEHOLDER_MARKERS.some((m) => trimmed.includes(m));
}

function resolveKeyForProvider(provider: ProviderId): {
  key: string | null;
  keySource: string;
  missingEnv: string;
} {
  switch (provider) {
    case 'gemini': {
      const k = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY;
      return isUsableKey(k)
        ? {
            key: k.trim(),
            keySource: process.env.GEMINI_API_KEY ? 'env:GEMINI_API_KEY' : 'env:GOOGLE_GENERATIVE_AI_API_KEY',
            missingEnv: 'GEMINI_API_KEY',
          }
        : { key: null, keySource: 'none', missingEnv: 'GEMINI_API_KEY' };
    }
    case 'openai': {
      const k = process.env.OPENAI_API_KEY;
      return isUsableKey(k)
        ? { key: k.trim(), keySource: 'env:OPENAI_API_KEY', missingEnv: 'OPENAI_API_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'OPENAI_API_KEY' };
    }
    case 'anthropic': {
      const k = process.env.ANTHROPIC_API_KEY;
      return isUsableKey(k)
        ? { key: k.trim(), keySource: 'env:ANTHROPIC_API_KEY', missingEnv: 'ANTHROPIC_API_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'ANTHROPIC_API_KEY' };
    }
    case 'openrouter': {
      const k = process.env.OPENROUTER_API_KEY;
      return isUsableKey(k)
        ? { key: k.trim(), keySource: 'env:OPENROUTER_API_KEY', missingEnv: 'OPENROUTER_API_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'OPENROUTER_API_KEY' };
    }
    case 'groq': {
      const k = process.env.GROQ_API_KEY;
      return isUsableKey(k)
        ? { key: k.trim(), keySource: 'env:GROQ_API_KEY', missingEnv: 'GROQ_API_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'GROQ_API_KEY' };
    }
    case 'mistral': {
      const k = process.env.MISTRAL_API_KEY;
      return isUsableKey(k)
        ? { key: k.trim(), keySource: 'env:MISTRAL_API_KEY', missingEnv: 'MISTRAL_API_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'MISTRAL_API_KEY' };
    }
    case 'cohere': {
      const k = process.env.COHERE_API_KEY;
      return isUsableKey(k)
        ? { key: k.trim(), keySource: 'env:COHERE_API_KEY', missingEnv: 'COHERE_API_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'COHERE_API_KEY' };
    }
    case 'kling': {
      const ak = process.env.KLING_ACCESS_KEY;
      const sk = process.env.KLING_SECRET_KEY;
      if (ak && isUsableKey(ak) && ak.trim().startsWith('api-key-kling-')) {
        return { key: `bearer:${ak.trim()}`, keySource: 'env:KLING_ACCESS_KEY(bearer)', missingEnv: 'KLING_ACCESS_KEY' };
      }
      if (sk && isUsableKey(sk) && sk.trim().startsWith('api-key-kling-')) {
        return { key: `bearer:${sk.trim()}`, keySource: 'env:KLING_SECRET_KEY(bearer)', missingEnv: 'KLING_SECRET_KEY' };
      }
      return isUsableKey(ak) && isUsableKey(sk)
        ? { key: `${ak.trim()}:${sk.trim()}`, keySource: 'env:KLING_ACCESS_KEY+KLING_SECRET_KEY', missingEnv: 'KLING_ACCESS_KEY+KLING_SECRET_KEY' }
        : { key: null, keySource: 'none', missingEnv: 'KLING_ACCESS_KEY, KLING_SECRET_KEY' };
    }
    default:
      return { key: null, keySource: 'none', missingEnv: 'N/A' };
  }
}

async function discoverProviderModels(
  provider: ProviderId,
  apiKey: string
): Promise<Set<string> | null> {
  try {
    if (provider === 'gemini') {
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: { 'x-goog-api-key': apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      return new Set((json.models ?? []).map((m) => (m.name ?? '').replace(/^models\//, '')));
    }
    if (provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      return new Set((json.data ?? []).map((m) => m.id ?? ''));
    }
    if (provider === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2026-10-21',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      return new Set((json.data ?? []).map((m) => m.id ?? ''));
    }
    const openaiCompatModelsUrl: Partial<Record<ProviderId, string>> = {
      openrouter: 'https://openrouter.ai/api/v1/models',
      groq: 'https://api.groq.com/openai/v1/models',
      mistral: 'https://api.mistral.ai/v1/models',
      cohere: 'https://api.cohere.ai/compatibility/v1/models',
    };
    const compatUrl = openaiCompatModelsUrl[provider];
    if (compatUrl) {
      const res = await fetch(compatUrl, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      return new Set((json.data ?? []).map((m) => m.id ?? ''));
    }
    return null;
  } catch {
    return null;
  }
}

async function probeSingleTokenStream(
  model: CatalogModel,
  apiKey: string
): Promise<{ ok: boolean; usageReturned: boolean; ttftMs: number | null; error?: string }> {
  const startedAt = performance.now();
  let ttftMs: number | null = null;
  let usageReturned = false;

  try {
    let res: Response;
    if (model.provider === 'gemini') {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.id)}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'OK' }] }],
            generationConfig: { maxOutputTokens: 1, temperature: 0 },
          }),
          signal: AbortSignal.timeout(25000),
        }
      );
    } else if (model.provider === 'anthropic') {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2026-10-21',
        },
        body: JSON.stringify({
          model: model.id,
          max_tokens: 1,
          stream: true,
          messages: [{ role: 'user', content: 'OK' }],
        }),
        signal: AbortSignal.timeout(15000),
      });
    } else {
      const baseUrls: Partial<Record<ProviderId, string>> = {
        openrouter: 'https://openrouter.ai/api/v1/chat/completions',
        groq: 'https://api.groq.com/openai/v1/chat/completions',
        mistral: 'https://api.mistral.ai/v1/chat/completions',
        cohere: 'https://api.cohere.ai/compatibility/v1/chat/completions',
        openai: 'https://api.openai.com/v1/chat/completions',
      };
      const url = baseUrls[model.provider] ?? 'https://api.openai.com/v1/chat/completions';
      const payload: Record<string, unknown> = {
        model: model.id,
        max_tokens: model.provider === 'groq' ? 8 : 1,
        stream: true,
        stream_options: { include_usage: true },
        messages: [{ role: 'user', content: 'OK' }],
      };
      if (model.provider === 'groq') {
        payload.temperature = 0.01;
      }
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
    }

    if (!res.ok || !res.body) {
      let detail = '';
      try {
        const errText = await res.text();
        const parsed = JSON.parse(errText) as { error?: { message?: string; type?: string }; message?: string };
        const rawMsg = (parsed?.error?.message || parsed?.message || '').replace(/\s+/g, ' ').trim();
        if (rawMsg) {
          detail = `: ${rawMsg.slice(0, 72)}`;
        }
      } catch {
        // Ignore body parse failure
      }
      return {
        ok: false,
        usageReturned: false,
        ttftMs: null,
        error: `HTTP ${res.status}${detail}`,
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let gotAnyFrame = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (ttftMs === null && value && value.byteLength > 0) {
        ttftMs = Math.round(performance.now() - startedAt);
      }
      buffer += decoder.decode(value, { stream: true });
      if (buffer.includes('usage') || buffer.includes('usageMetadata')) {
        usageReturned = true;
      }
      if (buffer.includes('data:')) {
        gotAnyFrame = true;
      }
    }
    buffer += decoder.decode();
    if (buffer.includes('usage') || buffer.includes('usageMetadata')) {
      usageReturned = true;
    }

    return { ok: gotAnyFrame, usageReturned, ttftMs };
  } catch (err) {
    return {
      ok: false,
      usageReturned: false,
      ttftMs,
      error: err instanceof Error ? err.message : 'network error',
    };
  }
}

async function checkHealthEndpoint(baseUrl: string): Promise<void> {
  const target = `${baseUrl.replace(/\/$/, '')}/api/health`;
  const startedAt = performance.now();
  try {
    const res = await fetch(target, { signal: AbortSignal.timeout(8000) });
    const ms = Math.round(performance.now() - startedAt);
    const body = await res.text();
    console.log(`\nHealth Check (${target}): HTTP ${res.status} in ${ms}ms`);
    console.log(body);
  } catch (err) {
    console.error(
      `\nHealth Check (${target}) FAILED:`,
      err instanceof Error ? err.message : String(err)
    );
  }
}

async function main(): Promise<void> {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  loadEnvLocalIfPresent(rootDir);

  const args = process.argv.slice(2);
  const baseUrlIdx = args.indexOf('--base-url');
  if (baseUrlIdx !== -1 && args[baseUrlIdx + 1]) {
    await checkHealthEndpoint(args[baseUrlIdx + 1]);
  }

  const jiti = createJiti(import.meta.url, {
    alias: { '@': path.join(rootDir, 'src') },
  });
  const registryMod = (await jiti.import(
    path.join(rootDir, 'src/lib/ai/registry.ts')
  )) as { MODEL_CATALOG: CatalogModel[] };

  const catalog = registryMod.MODEL_CATALOG.filter((m) => !m.isAutoRoute);
  const discoveryCache = new Map<ProviderId, Set<string> | null>();
  const rows: TruthRow[] = [];

  for (const model of catalog) {
    const { key, keySource, missingEnv } = resolveKeyForProvider(model.provider);
    if (!key) {
      rows.push({
        model_id: model.id,
        provider: model.provider,
        key_source: `none (${missingEnv})`,
        live_discovery: 'skipped',
        streaming_ok: 'skipped',
        usage_returned: 'skipped',
        ttft_ms: 'n/a',
        grade: '⚪ NEEDS KEY',
      });
      continue;
    }

    if (!discoveryCache.has(model.provider)) {
      discoveryCache.set(model.provider, await discoverProviderModels(model.provider, key));
    }
    const discovered = discoveryCache.get(model.provider);
    const liveDiscovery =
      discovered === null || discovered === undefined
        ? 'unavailable'
        : discovered.has(model.id)
          ? 'yes'
          : 'missing';

    if (model.provider === 'kling') {
      const startedAt = performance.now();
      let klingOk = false;
      let klingErr = '';
      if (key.startsWith('bearer:')) {
        try {
          const r = await fetch('https://api.klingai.com/v1/images/generations?pageNum=1&pageSize=1', {
            headers: { Authorization: `Bearer ${key.slice(7)}`, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
          });
          klingOk = r.ok;
          if (!r.ok) klingErr = `HTTP ${r.status}`;
        } catch (err) {
          klingErr = err instanceof Error ? err.message : 'network error';
        }
      }
      const ms = Math.round(performance.now() - startedAt);
      rows.push({
        model_id: model.id,
        provider: model.provider,
        key_source: keySource,
        live_discovery: klingOk ? 'yes (read-only auth)' : 'n/a (async media)',
        streaming_ok: 'n/a (async studio)',
        usage_returned: 'n/a',
        ttft_ms: klingOk ? String(ms) : 'n/a',
        grade: klingOk ? '✅ LIVE' : klingErr ? `🔴 BROKEN (${klingErr})` : '🟡 KEY PRESENT (skip billable render)',
      });
      continue;
    }

    const probe = await probeSingleTokenStream(model, key);
    rows.push({
      model_id: model.id,
      provider: model.provider,
      key_source: keySource,
      live_discovery: liveDiscovery,
      streaming_ok: probe.ok ? 'yes' : `no (${probe.error ?? 'empty'})`,
      usage_returned: probe.usageReturned ? 'yes' : 'no',
      ttft_ms: probe.ttftMs !== null ? String(probe.ttftMs) : 'n/a',
      grade: probe.ok ? '✅ LIVE' : '🔴 BROKEN',
    });
  }

  console.log('\n| model_id | provider | key_source | live_discovery | streaming_ok | usage_returned | ttft_ms | grade |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    console.log(
      `| ${r.model_id} | ${r.provider} | ${r.key_source} | ${r.live_discovery} | ${r.streaming_ok} | ${r.usage_returned} | ${r.ttft_ms} | ${r.grade} |`
    );
  }
}

void main();
