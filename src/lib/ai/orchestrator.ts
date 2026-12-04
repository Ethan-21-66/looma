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

export interface OrchestratorTextResult {
  text: string;
  modelId: string;
  usedFallback: boolean;
  liveLlmUsed: boolean;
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

async function getCandidateOrchestratorModels(params: {
  requestedOrchestratorId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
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

  for (const id of candidateIds) {
    if (!id || seen.has(id)) continue;
    const def = getModelById(id, customModels);
    if (!def || def.isAutoRoute || !def.modes.includes('chat')) continue;
    seen.add(id);
    candidates.push(def);
  }

  for (const def of [
    ...MODEL_CATALOG.filter((m) => m.modes.includes('chat') && !m.isAutoRoute),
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
 * Resolves an active, runnable Orchestration Layer model and API key,
 * automatically falling back to the user's active or working configured
 * model whenever the chosen orchestrator's provider key is missing.
 */
export async function resolveOrchestratorExecution(params: {
  orchestratorModelId?: string | null;
  fallbackModelId?: string | null;
  userId?: string | null;
}): Promise<OrchestratorResolution | null> {
  const { requestedId, candidates } =
    await getCandidateOrchestratorModels({
      requestedOrchestratorId: params.orchestratorModelId,
      fallbackModelId: params.fallbackModelId,
      userId: params.userId,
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

  for (const candidate of candidates) {
    const lookupKey = `${candidate.provider}:${candidate.customProviderId ?? ''}`;
    const resolved = keyMap.get(lookupKey) ?? null;
    if (!resolved || !isUsableKey(resolved.apiKey)) {
      continue;
    }
    const usedFallback = candidate.id !== requestedId;
    return {
      modelDef: candidate,
      apiKey: resolved.apiKey,
      usedFallback,
      reason: usedFallback
        ? `Orchestrator ${requestedId} has no configured API key; fell back to ${candidate.name}.`
        : undefined,
    };
  }

  return null;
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
  const result = await generateText({
    model,
    system: params.systemPrompt,
    prompt: params.prompt,
    maxOutputTokens: params.maxOutputTokens ?? 1024,
    temperature: params.temperature ?? 0.2,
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
  const resolution = await resolveOrchestratorExecution({
    orchestratorModelId: params.orchestratorModelId,
    fallbackModelId: params.fallbackModelId,
    userId: params.userId,
  });
  if (!resolution) {
    return null;
  }

  const text = await invokeModelText({
    modelDef: resolution.modelDef,
    apiKey: resolution.apiKey,
    systemPrompt: params.systemPrompt,
    prompt: params.prompt,
    maxOutputTokens: params.maxOutputTokens,
    temperature: params.temperature,
    abortSignal: params.abortSignal,
  });

  if (!text) {
    return null;
  }

  return {
    text,
    modelId: resolution.modelDef.id,
    usedFallback: resolution.usedFallback,
    liveLlmUsed: true,
  };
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
  const resolution = await resolveOrchestratorExecution({
    orchestratorModelId: params.orchestratorModelId,
    fallbackModelId: params.fallbackModelId,
    userId: params.userId,
  });
  if (!resolution) {
    return null;
  }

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

  if (!text) {
    return null;
  }

  const parsedJson = extractJsonObject(text);
  const validated = params.schema.parse(parsedJson);

  return {
    data: validated,
    modelId: resolution.modelDef.id,
    usedFallback: resolution.usedFallback,
    liveLlmUsed: true,
  };
}

/**
 * Classifies prompt complexity under a tight <280ms budget using the
 * user's Orchestration Layer Model and falls back cleanly to the
 * deterministic router when offline, unkeyed, or timed out.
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
    };
  }

  try {
    const timeoutSignal = AbortSignal.timeout(260);
    const combinedSignal = params.abortSignal
      ? AbortSignal.any([params.abortSignal, timeoutSignal])
      : timeoutSignal;

    const llmResult = await runOrchestratorJson({
      orchestratorModelId: configuredOrchestrator,
      userId: params.userId,
      systemPrompt:
        'Classify the user prompt into one intent: "vision_multimodal", "long_doc", "web_search", "deep_coding", "research_proof", "quick_qa", or "general". Return strict JSON: {"intent":"...","reason":"short 6-word reason"}.',
      prompt: `Prompt (${params.promptText.length} chars):\n${params.promptText.slice(0, 800)}`,
      schema: ClassificationSchema,
      maxOutputTokens: 96,
      temperature: 0,
      abortSignal: combinedSignal,
    });

    if (llmResult) {
      const picked = selectModelForIntent({
        intent: llmResult.data.intent,
        routingPolicy: params.routingPolicy,
        availableProviders: params.availableProviders,
        customModels: params.customModels,
      });
      return {
        modelId: picked.modelId,
        intent: llmResult.data.intent,
        reason:
          params.routingPolicy && params.routingPolicy !== 'best_quality'
            ? `${picked.reason} (${llmResult.data.reason})`
            : llmResult.data.reason,
        orchestratedBy: llmResult.modelId,
        liveLlmUsed: true,
      };
    }
  } catch {
    // Intentionally swallow latency-budget timeouts and fall back deterministically
  }

  return {
    modelId: deterministic.modelId,
    intent: deterministic.intent,
    reason: deterministic.reason,
    orchestratedBy: configuredOrchestrator,
    liveLlmUsed: false,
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
}): Promise<OrchestratorTextResult> {
  const trimmed = params.promptText.trim();
  const configuredId = normalizeModelId(
    params.orchestratorModelId || DEFAULT_ORCHESTRATOR_MODEL_ID
  );

  try {
    const res = await runOrchestratorText({
      orchestratorModelId: configuredId,
      fallbackModelId: params.fallbackModelId,
      userId: params.userId,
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
    if (res?.text) {
      return res;
    }
  } catch {
    // Fall back deterministically below
  }

  return {
    text: buildDeterministicEnhancedPrompt(trimmed),
    modelId: configuredId,
    usedFallback: true,
    liveLlmUsed: false,
  };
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
    text: buildDeterministicThreadTitle(params.userMessage),
    modelId: configuredId,
    usedFallback: true,
    liveLlmUsed: false,
  };
}
