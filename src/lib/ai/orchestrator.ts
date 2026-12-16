import { GoogleGenAI } from '@google/genai';
import { generateText } from 'ai';
import { z } from 'zod';
import {
  customModelToDefinition,
  DEFAULT_MODEL_ID,
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  getModelById,
  MODEL_CATALOG,
  normalizeModelId,
  RECOMMENDED_ORCHESTRATOR_MODEL_IDS,
  selectModelForIntent,
  selectSmartRouteModel,
  type SmartRouteIntent,
} from '@/lib/ai/registry';
import {
  buildLanguageModel,
  inferLiveModelFromSlug,
  isUsableKey,
  resolveProviderApiKey,
} from '@/lib/ai/router';
import {
  getUserProfilePreferences,
  listCustomProvidersWithModels,
} from '@/lib/db/queries';
import type {
  AIProvider,
  AttachmentRef,
  CustomModelItem,
  ModelDefinition,
  RoutingPolicy,
} from '@/types/ai';

export interface OrchestratorResolution {
  modelDef: ModelDefinition;
  apiKey: string;
  usedFallback: boolean;
  reason?: string;
}

export const ORCHESTRATOR_ROUTING_TIMEOUT_MS = 2500;

export interface OrchestratorTextResult {
  ok: boolean;
  text: string;
  modelId: string;
  usedFallback: boolean;
  liveLlmUsed: boolean;
  source?: 'llm' | 'demo_preview' | 'error';
  errorCode?: 'KEY_MISSING' | 'TIMEOUT' | 'UPSTREAM_5XX';
  errorMessage?: string;
}

export interface OrchestratorJsonResult<T> {
  data: T;
  modelId: string;
  usedFallback: boolean;
  liveLlmUsed: boolean;
}

export interface ClassificationResult {
  modelId: string;
  intent: SmartRouteIntent;
  reason: string;
  orchestratedBy: string;
  liveLlmUsed: boolean;
  source: 'llm' | 'heuristic';
}

const ClassificationSchema = z.object({
  intent: z.enum([
    'vision_multimodal',
    'long_doc',
    'web_search',
    'deep_coding',
    'research_proof',
    'quick_qa',
    'general',
  ]),
  reason: z.string().min(1).max(160),
});

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF]/;

async function getCandidateOrchestratorModels(params: {
  requestedOrchestratorId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  promptText?: string;
}): Promise<{
  requestedId: string;
  candidates: ModelDefinition[];
}> {
  let effectiveRequested = params.requestedOrchestratorId?.trim();
  if (!effectiveRequested && params.userId) {
    try {
      const prefs = await getUserProfilePreferences(params.userId);
      effectiveRequested = prefs.orchestratorModel;
    } catch {
      effectiveRequested = DEFAULT_ORCHESTRATOR_MODEL_ID;
    }
  }
  const normalizedRequested = normalizeModelId(
    effectiveRequested || DEFAULT_ORCHESTRATOR_MODEL_ID
  );

  const customModels = params.userId
    ? await listCustomProvidersWithModels(params.userId)
        .then((providers) => providers.flatMap((p) => p.models))
        .catch(() => [])
    : [];

  const candidateIds: string[] = [normalizedRequested];
  if (params.fallbackModelId) {
    candidateIds.push(normalizeModelId(params.fallbackModelId));
  }
  for (const id of RECOMMENDED_ORCHESTRATOR_MODEL_IDS) {
    candidateIds.push(id);
  }
  candidateIds.push(DEFAULT_MODEL_ID);

  const seen = new Set<string>();
  const candidates: ModelDefinition[] = [];

  const allowArabicFirstModel =
    normalizedRequested === 'allam-2-7b' ||
    ARABIC_SCRIPT_RE.test(params.promptText ?? '');

  for (const id of candidateIds) {
    if (!id || seen.has(id)) continue;
    if (id === 'allam-2-7b' && !allowArabicFirstModel) continue;
    const def = getModelById(id, customModels) ?? inferLiveModelFromSlug(id);
    if (!def || def.isAutoRoute || !def.modes.includes('chat')) continue;
    seen.add(id);
    candidates.push(def);
  }

  for (const def of [
    ...MODEL_CATALOG.filter(
      (m) =>
        m.modes.includes('chat') &&
        !m.isAutoRoute &&
        (m.id !== 'allam-2-7b' || allowArabicFirstModel)
    ),
    ...customModels.map(customModelToDefinition),
  ]) {
    if (seen.has(def.id)) continue;
    seen.add(def.id);
    candidates.push(def);
  }

  return {
    requestedId: candidates[0]?.id ?? DEFAULT_ORCHESTRATOR_MODEL_ID,
    candidates,
  };
}

/**
 * Resolves all candidate Orchestration Layer models in priority order whose
 * provider API keys are configured, allowing multi-provider orchestrator failover
 * on 429/402/5xx/timeouts without waiting on AI SDK internal retries.
 */
export async function resolveOrchestratorCandidates(params: {
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  promptText?: string;
}): Promise<OrchestratorResolution[]> {
  const { requestedId, candidates } =
    await getCandidateOrchestratorModels({
      requestedOrchestratorId: params.orchestratorModelId,
      fallbackModelId: params.fallbackModelId,
      userId: params.userId,
      promptText: params.promptText,
    });

  const keyRequests = new Map<
    string,
    { provider: AIProvider; customProviderId?: string }
  >();
  for (const candidate of candidates) {
    const key = `${candidate.provider}:${candidate.customProviderId ?? ''}`;
    if (!keyRequests.has(key)) {
      keyRequests.set(key, {
        provider: candidate.provider,
        customProviderId: candidate.customProviderId,
      });
    }
  }

  const keyEntries = await Promise.all(
    Array.from(keyRequests.entries()).map(async ([lookupKey, req]) => [
      lookupKey,
      await resolveProviderApiKey(
        req.provider,
        params.userId,
        req.customProviderId
      ),
    ] as const)
  );
  const keyMap = new Map(keyEntries);

  const resolutions: OrchestratorResolution[] = [];
  for (const candidate of candidates) {
    const lookupKey = `${candidate.provider}:${candidate.customProviderId ?? ''}`;
    const resolved = keyMap.get(lookupKey) ?? null;
    if (!resolved || !isUsableKey(resolved.apiKey)) {
      continue;
    }
    const usedFallback = candidate.id !== requestedId;
    resolutions.push({
      modelDef: candidate,
      apiKey: resolved.apiKey,
      usedFallback,
      reason: usedFallback
        ? `Orchestrator ${requestedId} fell back to ${candidate.name}.`
        : undefined,
    });
  }

  return resolutions;
}

export async function resolveOrchestratorExecution(params: {
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  promptText?: string;
}): Promise<OrchestratorResolution | null> {
  const candidates = await resolveOrchestratorCandidates(params);
  return candidates[0] ?? null;
}

function isNonRetryableOrchestratorAuthError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\b(401|403)\b|invalid.?api.?key|api_key_invalid|unauthorized/i.test(
    msg
  );
}

async function invokeModelText(params: {
  modelDef: ModelDefinition;
  apiKey: string;
  systemPrompt: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  abortSignal?: AbortSignal;
}): Promise<string> {
  if (params.modelDef.provider === 'gemini') {
    const ai = new GoogleGenAI({ apiKey: params.apiKey });
    const response = await ai.models.generateContent({
      model: params.modelDef.id,
      contents: params.prompt,
      config: {
        systemInstruction: params.systemPrompt,
        maxOutputTokens: params.maxOutputTokens ?? 1024,
        temperature: params.temperature ?? 0.2,
        ...(params.jsonMode ? { responseMimeType: 'application/json' } : {}),
        ...(params.abortSignal ? { abortSignal: params.abortSignal } : {}),
      },
    });
    return (response.text ?? '').trim();
  }

  const model = buildLanguageModel(params.modelDef, params.apiKey);
  const effectiveTemperature =
    params.modelDef.provider === 'groq' &&
    typeof params.temperature === 'number' &&
    params.temperature <= 0
      ? 0.01
      : (params.temperature ?? 0.2);
  const result = await generateText({
    model,
    system: params.systemPrompt,
    prompt: params.prompt,
    maxOutputTokens: params.maxOutputTokens ?? 1024,
    temperature: effectiveTemperature,
    maxRetries: 0,
    abortSignal: params.abortSignal,
  });
  return result.text.trim();
}

export async function runOrchestratorText(params: {
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  systemPrompt: string;
  prompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  abortSignal?: AbortSignal;
}): Promise<OrchestratorTextResult | null> {
  const candidates = await resolveOrchestratorCandidates({
    orchestratorModelId: params.orchestratorModelId,
    fallbackModelId: params.fallbackModelId,
    userId: params.userId,
    promptText: params.prompt,
  });
  if (candidates.length === 0) {
    return null;
  }

  let lastError: unknown = null;
  for (let idx = 0; idx < candidates.length; idx += 1) {
    if (params.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const resolution = candidates[idx]!;
    try {
      const text = await invokeModelText({
        modelDef: resolution.modelDef,
        apiKey: resolution.apiKey,
        systemPrompt: params.systemPrompt,
        prompt: params.prompt,
        maxOutputTokens: params.maxOutputTokens,
        temperature: params.temperature,
        abortSignal: params.abortSignal,
      });

      if (text) {
        return {
          ok: true,
          text,
          modelId: resolution.modelDef.id,
          usedFallback: resolution.usedFallback || idx > 0,
          liveLlmUsed: true,
          source: 'llm',
        };
      }
    } catch (err) {
      if (params.abortSignal?.aborted) {
        throw err;
      }
      lastError = err;
    }
  }

  if (lastError) {
    throw lastError;
  }
  return null;
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() || trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  const slice =
    firstBrace !== -1 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;
  return JSON.parse(slice);
}

export async function runOrchestratorJson<T>(params: {
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  systemPrompt: string;
  prompt: string;
  schema: z.ZodType<T>;
  maxOutputTokens?: number;
  temperature?: number;
  abortSignal?: AbortSignal;
}): Promise<OrchestratorJsonResult<T> | null> {
  const candidates = await resolveOrchestratorCandidates({
    orchestratorModelId: params.orchestratorModelId,
    fallbackModelId: params.fallbackModelId,
    userId: params.userId,
    promptText: params.prompt,
  });
  if (candidates.length === 0) {
    return null;
  }

  let lastError: unknown = null;
  for (let idx = 0; idx < candidates.length; idx += 1) {
    if (params.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const resolution = candidates[idx]!;
    try {
      const text = await invokeModelText({
        modelDef: resolution.modelDef,
        apiKey: resolution.apiKey,
        systemPrompt: params.systemPrompt,
        prompt: params.prompt,
        maxOutputTokens: params.maxOutputTokens ?? 900,
        temperature: params.temperature ?? 0.1,
        jsonMode: resolution.modelDef.provider === 'gemini',
        abortSignal: params.abortSignal,
      });

      if (!text) continue;

      const parsedJson = extractJsonObject(text);
      const validated = params.schema.parse(parsedJson);

      return {
        data: validated,
        modelId: resolution.modelDef.id,
        usedFallback: resolution.usedFallback || idx > 0,
        liveLlmUsed: true,
      };
    } catch (err) {
      if (params.abortSignal?.aborted) {
        throw err;
      }
      lastError = err;
    }
  }

  if (lastError) {
    throw lastError;
  }
  return null;
}

/**
 * Classifies prompt complexity under a bounded 2500ms budget (with 1 retry on transient LLM errors)
 * using the user's Orchestration Layer Model and falls back cleanly to the
 * heuristic router when offline, unkeyed, or timed out while tagging `source`.
 */
export async function classifyPromptWithOrchestrator(params: {
  promptText: string;
  attachments?: AttachmentRef[];
  tavilyEnabled?: boolean;
  routingPolicy?: RoutingPolicy;
  availableProviders?: Set<AIProvider>;
  customModels?: CustomModelItem[];
  orchestratorModelId?: string | null;
  userId?: string | null;
  abortSignal?: AbortSignal;
}): Promise<ClassificationResult> {
  const deterministic = selectSmartRouteModel({
    promptText: params.promptText,
    attachments: params.attachments,
    tavilyEnabled: params.tavilyEnabled,
    routingPolicy: params.routingPolicy,
    availableProviders: params.availableProviders,
    customModels: params.customModels,
  });
  const configuredOrchestrator = normalizeModelId(
    params.orchestratorModelId || DEFAULT_ORCHESTRATOR_MODEL_ID
  );

  const hasImageAttachment = Boolean(
    params.attachments?.some((att) => att.type.startsWith('image/'))
  );
  if (
    hasImageAttachment ||
    params.abortSignal?.aborted ||
    (params.availableProviders && params.availableProviders.size === 0)
  ) {
    return {
      modelId: deterministic.modelId,
      intent: deterministic.intent,
      reason: deterministic.reason,
      orchestratedBy: configuredOrchestrator,
      liveLlmUsed: false,
      source: 'heuristic',
    };
  }

  const candidates = await resolveOrchestratorCandidates({
    orchestratorModelId: configuredOrchestrator,
    userId: params.userId,
    promptText: params.promptText,
  });
  // Fail over across distinct orchestrator candidates, or retry once when only a single provider is configured.
  const attemptPlan =
    candidates.length > 1
      ? candidates.slice(0, 4)
      : candidates.length === 1
        ? [candidates[0]!, candidates[0]!]
        : [];

  for (const resolution of attemptPlan) {
    if (params.abortSignal?.aborted) break;
    try {
      const timeoutSignal = AbortSignal.timeout(ORCHESTRATOR_ROUTING_TIMEOUT_MS);
      const combinedSignal = params.abortSignal
        ? AbortSignal.any([params.abortSignal, timeoutSignal])
        : timeoutSignal;

      const text = await invokeModelText({
        modelDef: resolution.modelDef,
        apiKey: resolution.apiKey,
        systemPrompt:
          'Classify the user prompt into one intent: "vision_multimodal", "long_doc", "web_search", "deep_coding", "research_proof", "quick_qa", or "general". Return strict JSON: {"intent":"...","reason":"short 6-word reason"}.',
        prompt: `Prompt (${params.promptText.length} chars):\n${params.promptText.slice(0, 800)}`,
        maxOutputTokens: 96,
        temperature: 0,
        jsonMode: resolution.modelDef.provider === 'gemini',
        abortSignal: combinedSignal,
      });

      if (text) {
        const parsedJson = extractJsonObject(text);
        const llmData = ClassificationSchema.parse(parsedJson);
        const picked = selectModelForIntent({
          intent: llmData.intent,
          routingPolicy: params.routingPolicy,
          availableProviders: params.availableProviders,
          customModels: params.customModels,
        });
        return {
          modelId: picked.modelId,
          intent: llmData.intent,
          reason:
            params.routingPolicy && params.routingPolicy !== 'best_quality'
              ? `${picked.reason} (${llmData.reason})`
              : llmData.reason,
          orchestratedBy: resolution.modelDef.id,
          liveLlmUsed: true,
          source: 'llm',
        };
      }
    } catch (err) {
      if (isNonRetryableOrchestratorAuthError(err) && candidates.length === 1) {
        break;
      }
      // Fail over cleanly to the next candidate on 429/402/5xx/timeout before falling back to heuristic
    }
  }

  return {
    modelId: deterministic.modelId,
    intent: deterministic.intent,
    reason: deterministic.reason,
    orchestratedBy: configuredOrchestrator,
    liveLlmUsed: false,
    source: 'heuristic',
  };
}

export function buildDeterministicEnhancedPrompt(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  if (
    trimmed.includes('Objective:') ||
    trimmed.includes('Requirements:') ||
    trimmed.includes('Output Format:')
  ) {
    return trimmed;
  }

  return [
    `Objective: ${trimmed}`,
    '',
    'Requirements:',
    '- Prioritize concrete, verifiable engineering accuracy and edge cases',
    '- Highlight key architectural tradeoffs or assumptions briefly',
    '',
    'Output Format:',
    '- Structured markdown with clear sections, exact commands/code, and concise summary',
  ].join('\n');
}

export async function enhancePromptWithOrchestrator(params: {
  promptText: string;
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  abortSignal?: AbortSignal;
  demoPreviewMode?: boolean;
}): Promise<OrchestratorTextResult> {
  const trimmed = params.promptText.trim();
  const configuredId = normalizeModelId(
    params.orchestratorModelId || DEFAULT_ORCHESTRATOR_MODEL_ID
  );

  const resolution = await resolveOrchestratorExecution({
    orchestratorModelId: configuredId,
    fallbackModelId: params.fallbackModelId,
    userId: params.userId,
    promptText: trimmed,
  });

  if (!resolution) {
    if (params.demoPreviewMode) {
      return {
        ok: true,
        text: buildDeterministicEnhancedPrompt(trimmed),
        modelId: configuredId,
        usedFallback: true,
        liveLlmUsed: false,
        source: 'demo_preview',
      };
    }
    return {
      ok: false,
      text: trimmed,
      modelId: configuredId,
      usedFallback: false,
      liveLlmUsed: false,
      source: 'error',
      errorCode: 'KEY_MISSING',
      errorMessage:
        'No API key configured for Prompt Enhancer. Add a provider key in Settings or enable Demo Preview Mode.',
    };
  }

  try {
    const text = await invokeModelText({
      modelDef: resolution.modelDef,
      apiKey: resolution.apiKey,
      systemPrompt: [
        'You are Looma’s prompt optimization orchestrator.',
        'Rewrite the user’s draft prompt so it is sharper, unambiguous, structured with clear Objective, Requirements/Constraints, and Output Format.',
        'Preserve the exact user intent and technical terms. Output ONLY the enhanced prompt text without preamble or markdown fences.',
      ].join(' '),
      prompt: trimmed,
      maxOutputTokens: 512,
      temperature: 0.2,
      abortSignal: params.abortSignal,
    });
    if (text) {
      return {
        ok: true,
        text,
        modelId: resolution.modelDef.id,
        usedFallback: resolution.usedFallback,
        liveLlmUsed: true,
        source: 'llm',
      };
    }

    if (params.demoPreviewMode) {
      return {
        ok: true,
        text: buildDeterministicEnhancedPrompt(trimmed),
        modelId: resolution.modelDef.id,
        usedFallback: true,
        liveLlmUsed: false,
        source: 'demo_preview',
      };
    }

    return {
      ok: false,
      text: trimmed,
      modelId: resolution.modelDef.id,
      usedFallback: resolution.usedFallback,
      liveLlmUsed: false,
      source: 'error',
      errorCode: 'UPSTREAM_5XX',
      errorMessage: 'Prompt Enhancer returned an empty response.',
    };
  } catch (err) {
    if (params.demoPreviewMode) {
      return {
        ok: true,
        text: buildDeterministicEnhancedPrompt(trimmed),
        modelId: resolution.modelDef.id,
        usedFallback: true,
        liveLlmUsed: false,
        source: 'demo_preview',
      };
    }
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' ||
        err.name === 'AbortError' ||
        /timeout|timed out/i.test(err.message));
    return {
      ok: false,
      text: trimmed,
      modelId: resolution.modelDef.id,
      usedFallback: resolution.usedFallback,
      liveLlmUsed: false,
      source: 'error',
      errorCode: isTimeout ? 'TIMEOUT' : 'UPSTREAM_5XX',
      errorMessage: isTimeout
        ? 'Prompt Enhancer timed out. Original draft kept intact.'
        : 'Prompt Enhancer upstream call failed. Original draft kept intact.',
    };
  }
}

export function buildDeterministicThreadTitle(promptText: string): string {
  const cleaned = promptText
    .replace(/[`*_#>\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'New Conversation';
  const words = cleaned.split(' ').slice(0, 6);
  const candidate = words.join(' ');
  return candidate.length > 52 ? `${candidate.slice(0, 49)}...` : candidate;
}

export async function generateThreadTitleWithOrchestrator(params: {
  userMessage: string;
  assistantMessage?: string;
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
  abortSignal?: AbortSignal;
}): Promise<OrchestratorTextResult> {
  const configuredId = normalizeModelId(
    params.orchestratorModelId || DEFAULT_ORCHESTRATOR_MODEL_ID
  );

  try {
    const snippet = params.assistantMessage
      ? `User: ${params.userMessage.slice(0, 400)}\nAssistant: ${params.assistantMessage.slice(0, 400)}`
      : `User: ${params.userMessage.slice(0, 600)}`;

    const res = await runOrchestratorText({
      orchestratorModelId: configuredId,
      fallbackModelId: params.fallbackModelId,
      userId: params.userId,
      systemPrompt:
        'Generate a crisp 4-to-6 word descriptive title for this conversation. Output ONLY the title text without quotes, trailing punctuation, or markdown.',
      prompt: snippet,
      maxOutputTokens: 24,
      temperature: 0.2,
      abortSignal: params.abortSignal,
    });

    if (res?.text) {
      const sanitized = res.text
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/[.!?]+$/, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 64);
      if (sanitized.length >= 3) {
        return {
          ...res,
          text: sanitized,
        };
      }
    }
  } catch {
    // Fall back deterministically
  }

  return {
    ok: true,
    text: buildDeterministicThreadTitle(params.userMessage),
    modelId: configuredId,
    usedFallback: true,
    liveLlmUsed: false,
  };
}
