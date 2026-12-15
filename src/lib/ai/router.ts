import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel, ModelMessage } from 'ai';
import {
  getDecryptedCustomProviderKey,
  getDecryptedUserApiKey,
  listCustomProvidersWithModels,
} from '@/lib/db/queries';
import { isPlaceholderValue } from '@/lib/env';
import { scrubSensitiveString } from '@/lib/security/sentry-scrub';
import { validateProviderBaseUrlStrict } from '@/lib/security/url-guard';
import type {
  AIProvider,
  AttachmentRef,
  CustomModelItem,
  LiveFetchedModel,
  ModelDefinition,
  RoutingMetadata,
  RoutingPolicy,
  TokenUsage,
} from '@/types/ai';
import {
  formatFallbackRoutingReason,
  formatFriendlyFallbackMessage,
  parseRawErrorMessage,
} from './error-classify';
import type { ApiKeyProvider } from '@/types/database';
import {
  ANTHROPIC_API_VERSION,
  type AiSdkToolSet,
  createOpenAICompatibleProviderClient,
  getProviderAdapter,
} from './adapters';
import { validateKlingCredentials } from './kling';
import {
  AUTO_ROUTE_MODEL_ID,
  customModelToDefinition,
  DEFAULT_MODEL_ID,
  estimateCostUsd,
  getFallbackChain,
  getModelById,
  isRetiredModelId,
  liveModelToDefinition,
  MODEL_CATALOG,
  modelSupportsTools,
  normalizeModelId,
} from './registry';

export const PRE_FIRST_TOKEN_TIMEOUT_MS = 12_000;

export function classifyFallbackError(err: unknown): {
  category: 'rate_limited' | 'quota_exceeded' | 'timeout' | 'upstream_5xx' | 'capability_or_request';
  label: string;
} {
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : undefined;
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();

  if (
    status === 402 ||
    /\b402\b|credit balance|insufficient_quota|no credits|billing/i.test(lower)
  ) {
    return { category: 'quota_exceeded', label: 'HTTP 402 quota/credit exhaustion' };
  }
  if (
    status === 429 ||
    /\b429\b|rate.?limit|too many requests|resource exhausted/i.test(lower)
  ) {
    return { category: 'rate_limited', label: 'HTTP 429 rate-limited' };
  }
  if (
    (err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError')) ||
    /timeout|timed out|pre-first-token/i.test(lower)
  ) {
    return { category: 'timeout', label: 'pre-first-token timeout' };
  }
  if (
    (typeof status === 'number' && status >= 500) ||
    /\b5\d\d\b|service unavailable|bad gateway|internal server error|econnreset|fetch failed/i.test(
      lower
    )
  ) {
    return { category: 'upstream_5xx', label: 'upstream 5xx error' };
  }
  return { category: 'capability_or_request', label: sanitizeProviderError(raw) };
}

export function resolveEffectiveToolsForModel(params: {
  modelDef: ModelDefinition;
  tools?: AiSdkToolSet;
}): {
  tools?: AiSdkToolSet;
  strippedForCapability: boolean;
} {
  if (!params.tools || Object.keys(params.tools).length === 0) {
    return { tools: undefined, strippedForCapability: false };
  }
  if (!modelSupportsTools(params.modelDef)) {
    return { tools: undefined, strippedForCapability: true };
  }
  return { tools: params.tools, strippedForCapability: false };
}

export class MissingApiKeyError extends Error {
  readonly code = 'MISSING_API_KEY';
  constructor(
    message = 'No API key configured for this provider. Add a BYOK key in Settings or enable Demo Preview Mode.'
  ) {
    super(message);
    this.name = 'MissingApiKeyError';
  }
}

export interface RouterMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ResolvedApiKey {
  apiKey: string;
  source: 'byok' | 'env';
}

export interface StreamExecutionResult {
  modelId: string;
  requestedModelId: string;
  provider: AIProvider;
  fallbackUsed: boolean;
  fallbackReason?: string;
  failedModelId?: string;
  failureCode?: string;
  rawFallbackError?: string;
  restarted?: boolean;
  capabilityWarning?: string;
  routing?: RoutingMetadata;
  autoRouted?: boolean;
  routingReason?: string;
  routingPolicy?: RoutingPolicy;
  orchestratedBy?: string;
  orchestratorSource?: 'llm' | 'heuristic';
  keySource: 'byok' | 'env' | 'mock';
  textStream: AsyncIterable<string>;
  getUsage: () => Promise<TokenUsage>;
}

export type StreamFactory = (params: {
  modelDef: ModelDefinition;
  apiKey: string;
  systemPrompt?: string;
  messages: ModelMessage[];
  routerMessages?: RouterMessage[];
  attachments?: AttachmentRef[];
  tools?: AiSdkToolSet;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  abortSignal?: AbortSignal;
}) => {
  textStream: AsyncIterable<string>;
  getUsage: () => Promise<TokenUsage>;
};

const PLACEHOLDER_KEYS = new Set([
  'AIza...',
  'sk-or-...',
  'sk-...',
  'sk-ant-...',
  'tvly-...',
]);

export function isUsableKey(value: string | undefined | null): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 8) return false;
  if (PLACEHOLDER_KEYS.has(trimmed)) return false;
  if (trimmed.endsWith('...')) return false;
  if (isPlaceholderValue(trimmed)) return false;
  return true;
}

function mapProviderToApiKeyProvider(
  provider: AIProvider
): ApiKeyProvider | null {
  if (
    provider === 'gemini' ||
    provider === 'anthropic' ||
    provider === 'openai' ||
    provider === 'openrouter' ||
    provider === 'groq' ||
    provider === 'mistral' ||
    provider === 'cohere'
  ) {
    return provider;
  }
  return null;
}

function getEnvKeyForProvider(provider: AIProvider): string | undefined {
  switch (provider) {
    case 'gemini':
      return (
        process.env.GEMINI_API_KEY ?? process.env.GOOGLE_GENERATIVE_AI_API_KEY
      );
    case 'openrouter':
      return process.env.OPENROUTER_API_KEY;
    case 'groq':
      return process.env.GROQ_API_KEY;
    case 'mistral':
      return process.env.MISTRAL_API_KEY;
    case 'cohere':
      return process.env.COHERE_API_KEY;
    case 'openai':
      return process.env.OPENAI_API_KEY;
    case 'anthropic':
      return process.env.ANTHROPIC_API_KEY;
    default:
      return undefined;
  }
}

export function sanitizeProviderError(message: string): string {
  return scrubSensitiveString(message);
}

export async function resolveProviderApiKey(
  provider: AIProvider,
  userId?: string | null,
  customProviderId?: string
): Promise<ResolvedApiKey | null> {
  if (provider === 'custom' && customProviderId) {
    if (userId) {
      const customKey = await getDecryptedCustomProviderKey(
        userId,
        customProviderId
      );
      if (customKey) {
        return { apiKey: customKey, source: 'byok' };
      }
    }
    return { apiKey: 'looma-local-key', source: 'env' };
  }

  const keyProvider = mapProviderToApiKeyProvider(provider);
  if (userId && keyProvider) {
    const byokKey = await getDecryptedUserApiKey(userId, keyProvider);
    if (isUsableKey(byokKey)) {
      return { apiKey: byokKey, source: 'byok' };
    }
  }

  const envKey = getEnvKeyForProvider(provider);
  if (isUsableKey(envKey)) {
    return { apiKey: envKey, source: 'env' };
  }

  return null;
}

export async function resolveAvailableProviders(
  userId?: string | null
): Promise<Set<AIProvider>> {
  const providers: AIProvider[] = [
    'gemini',
    'anthropic',
    'openai',
    'openrouter',
    'groq',
    'mistral',
    'cohere',
  ];
  const entries = await Promise.all(
    providers.map(async (p) => ({
      provider: p,
      hasKey: Boolean(await resolveProviderApiKey(p, userId)),
    }))
  );
  const available = new Set<AIProvider>();
  for (const entry of entries) {
    if (entry.hasKey) available.add(entry.provider);
  }
  return available;
}

export function buildLanguageModel(
  modelDef: ModelDefinition,
  apiKey: string
): LanguageModel {
  switch (modelDef.provider) {
    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey,
        headers: { 'anthropic-version': ANTHROPIC_API_VERSION },
      });
      return anthropic(modelDef.id);
    }
    case 'openai': {
      const openai = createOpenAI({ apiKey });
      return openai(modelDef.id);
    }
    case 'openrouter':
    case 'groq':
    case 'mistral':
    case 'cohere': {
      const client = createOpenAICompatibleProviderClient(
        modelDef.provider,
        apiKey
      );
      return client.chatModel(modelDef.id);
    }
    case 'custom': {
      if (!modelDef.customBaseUrl || !modelDef.customModelSlug) {
        throw new Error(
          `Custom model ${modelDef.name} is missing a base URL or model slug.`
        );
      }
      const customProvider = createOpenAICompatible({
        name: modelDef.customProviderName || 'custom',
        apiKey: apiKey || 'looma-local-key',
        baseURL: modelDef.customBaseUrl,
        includeUsage: true,
      });
      return customProvider.chatModel(modelDef.customModelSlug);
    }
    default:
      throw new Error(
        `Provider ${modelDef.provider} does not use buildLanguageModel.`
      );
  }
}

export function buildModelMessages(
  messages: RouterMessage[],
  modelDef: ModelDefinition,
  attachments: AttachmentRef[] = []
): ModelMessage[] {
  const imageAttachments = modelDef.supportsVision
    ? attachments.filter(
        (att) => att.type.startsWith('image/') && (att.dataUrl || att.signedUrl)
      )
    : [];

  if (imageAttachments.length === 0) {
    return messages;
  }

  const lastUserIndex = [...messages]
    .reverse()
    .findIndex((m) => m.role === 'user');
  if (lastUserIndex === -1) {
    return messages;
  }
  const actualIndex = messages.length - 1 - lastUserIndex;

  return messages.map((msg, idx) => {
    if (idx !== actualIndex || msg.role !== 'user') {
      return msg;
    }

    return {
      role: 'user',
      content: [
        { type: 'text', text: msg.content },
        ...imageAttachments.map((img) => ({
          type: 'image' as const,
          image: img.dataUrl ?? new URL(img.signedUrl!),
        })),
      ],
    };
  });
}

function defaultStreamFactory({
  modelDef,
  apiKey,
  systemPrompt,
  messages,
  routerMessages,
  attachments,
  tools,
  temperature,
  maxOutputTokens,
  topP,
  abortSignal,
}: Parameters<StreamFactory>[0]): ReturnType<StreamFactory> {
  const adapter = getProviderAdapter(modelDef.provider);
  const resolvedRouterMessages: RouterMessage[] =
    routerMessages ??
    messages.map((m) => ({
      role: m.role as 'user' | 'assistant' | 'system',
      content: typeof m.content === 'string' ? m.content : '',
    }));

  const { tools: effectiveTools } = resolveEffectiveToolsForModel({
    modelDef,
    tools,
  });

  return adapter.stream({
    modelDef,
    apiKey,
    systemPrompt,
    messages,
    routerMessages: resolvedRouterMessages,
    attachments,
    tools: effectiveTools,
    temperature,
    maxOutputTokens,
    topP,
    abortSignal,
  });
}

function createMockStream(params: {
  modelDef: ModelDefinition;
  requestedModelId: string;
  autoRouted?: boolean;
  routingReason?: string;
  routingPolicy?: RoutingPolicy;
  systemPrompt?: string;
  messages: RouterMessage[];
  attachments?: AttachmentRef[];
  abortSignal?: AbortSignal;
}): StreamExecutionResult {
  const lastUserMessage =
    [...params.messages].reverse().find((m) => m.role === 'user')?.content ??
    '';
  const hasHandoff = Boolean(
    params.systemPrompt?.includes('<context_handoff_ledger>')
  );
  const hasWebContext = Boolean(
    params.systemPrompt?.includes('<web_search_results>')
  );
  const hasRagContext = Boolean(
    params.systemPrompt?.includes('<uploaded_document_context>')
  );
  const imageCount = (params.attachments ?? []).filter((a) =>
    a.type.startsWith('image/')
  ).length;

  const contextTags: string[] = [];
  if (hasHandoff) contextTags.push('context handoff ledger');
  if (hasWebContext) contextTags.push('Tavily web citations');
  if (hasRagContext) contextTags.push('document RAG chunks');
  if (imageCount > 0) contextTags.push(`${imageCount} vision attachment(s)`);

  const replyText = [
    `**${params.modelDef.name}** _(local dev stream — no live API key configured)_\n\n`,
    contextTags.length > 0
      ? `Active grounding: ${contextTags.join(', ')}.\n\n`
      : '',
    `Received your prompt: "${lastUserMessage.slice(0, 140)}${
      lastUserMessage.length > 140 ? '…' : ''
    }"\n\n`,
    `To stream live completions from ${params.modelDef.name}, add your provider key in \`looma/.env.local\` or configure a BYOK key in [Settings](/settings).`,
  ].join('');

  const words = replyText.split(/(\s+)/).filter(Boolean);
  const promptTokens = Math.max(24, Math.ceil(lastUserMessage.length / 4));
  const completionTokens = Math.max(18, Math.ceil(replyText.length / 4));

  async function* generateChunks(): AsyncIterable<string> {
    for (const token of words) {
      if (params.abortSignal?.aborted) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      yield token;
    }
  }

  return {
    modelId: params.modelDef.id,
    requestedModelId: params.requestedModelId,
    provider: params.modelDef.provider,
    fallbackUsed: false,
    autoRouted: params.autoRouted,
    routingReason: params.routingReason,
    routingPolicy: params.routingPolicy,
    keySource: 'mock',
    textStream: generateChunks(),
    getUsage: async () => ({
      promptTokens,
      completionTokens,
      estimatedCostUsd: estimateCostUsd(
        params.modelDef.id,
        promptTokens,
        completionTokens
      ),
    }),
  };
}

async function primeFirstChunk(
  iterable: AsyncIterable<string>,
  abortSignal?: AbortSignal,
  firstTokenTimeoutMs: number = PRE_FIRST_TOKEN_TIMEOUT_MS,
  onFirstChunk?: () => void
): Promise<AsyncIterable<string>> {
  if (abortSignal?.aborted) {
    throw abortSignal.reason instanceof Error
      ? abortSignal.reason
      : new DOMException('Aborted', 'AbortError');
  }
  const iterator = iterable[Symbol.asyncIterator]();
  const onAbort = () => {
    void iterator.return?.();
  };
  abortSignal?.addEventListener('abort', onAbort, { once: true });

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      void iterator.return?.();
      reject(
        new DOMException(
          `Pre-first-token timeout after ${firstTokenTimeoutMs}ms`,
          'TimeoutError'
        )
      );
    }, firstTokenTimeoutMs);
  });

  try {
    let first = await Promise.race([iterator.next(), timeoutPromise]);

    while (!first.done && first.value === '') {
      if (abortSignal?.aborted) {
        throw abortSignal.reason instanceof Error
          ? abortSignal.reason
          : new DOMException('Aborted', 'AbortError');
      }
      first = await Promise.race([iterator.next(), timeoutPromise]);
    }

    if (timeoutId) clearTimeout(timeoutId);

    if (first.done) {
      throw new Error('Model stream finished without emitting any content.');
    }

    onFirstChunk?.();

    async function* replay(): AsyncIterable<string> {
      try {
        yield first.value;
        while (true) {
          if (abortSignal?.aborted) break;
          const next = await iterator.next();
          if (next.done || abortSignal?.aborted) break;
          if (next.value.length > 0) {
            yield next.value;
          }
        }
      } finally {
        abortSignal?.removeEventListener('abort', onAbort);
      }
    }

    return replay();
  } catch (err) {
    if (timeoutId) clearTimeout(timeoutId);
    abortSignal?.removeEventListener('abort', onAbort);
    throw err;
  }
}

async function resolveCustomModels(
  userId?: string | null
): Promise<CustomModelItem[]> {
  if (!userId) return [];
  try {
    const providers = await listCustomProvidersWithModels(userId);
    return providers.flatMap((p) => p.models);
  } catch {
    return [];
  }
}

export function inferLiveModelFromSlug(rawId: string): ModelDefinition | undefined {
  const id = normalizeModelId(rawId);
  if (!id || id.startsWith('custom:') || id === 'auto' || id === 'auto-route') {
    return undefined;
  }
  let provider: LiveFetchedModel['provider'] | null = null;
  if (
    id === 'allam-2-7b' ||
    id === 'openai/gpt-oss-120b' ||
    id === 'openai/gpt-oss-20b' ||
    id === 'openai/gpt-oss-safeguard-20b' ||
    id === 'qwen/qwen3.8-27b' ||
    id === 'llama-3.3-70b-versatile' ||
    id === 'llama-3.1-8b-instant' ||
    id.startsWith('meta-llama/llama-4-')
  ) {
    provider = 'groq';
  } else if (/^(command-a-|command-r|c4ai-aya)/i.test(id)) {
    provider = 'cohere';
  } else if (/^(mistral-|codestral-|ministral-|magistral-)/i.test(id)) {
    provider = 'mistral';
  } else if (id.includes('/')) {
    provider = 'openrouter';
  } else if (id.startsWith('gemini-')) {
    provider = 'gemini';
  } else if (id.startsWith('claude-')) {
    provider = 'anthropic';
  } else if (/^(gpt-|o1|o3|o4|chatgpt-)/i.test(id)) {
    provider = 'openai';
  }
  if (!provider) return undefined;
  return liveModelToDefinition({
    id,
    name: id,
    provider,
    contextWindow: provider === 'gemini' ? 1_000_000 : 128_000,
  });
}

export async function prewarmUserProviderKeys(
  userId?: string | null
): Promise<Set<AIProvider>> {
  return resolveAvailableProviders(userId);
}

export async function streamWithFallback(options: {
  requestedModelId: string;
  routingPolicy?: RoutingPolicy;
  orchestratorModelId?: string | null;
  userId?: string | null;
  systemPrompt?: string;
  messages: RouterMessage[];
  attachments?: AttachmentRef[];
  tools?: AiSdkToolSet;
  requireTools?: boolean;
  tavilyEnabled?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  abortSignal?: AbortSignal;
  firstTokenTimeoutMs?: number;
  streamFactory?: StreamFactory;
  demoPreviewMode?: boolean;
}): Promise<StreamExecutionResult> {
  if (options.abortSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const rawRequested = options.requestedModelId.trim();
  const isAutoRequested =
    rawRequested === AUTO_ROUTE_MODEL_ID || rawRequested === 'auto-route';

  const [customModels, availableProviders] = await Promise.all([
    resolveCustomModels(options.userId),
    isAutoRequested
      ? resolveAvailableProviders(options.userId)
      : Promise.resolve(null),
  ]);

  let effectiveRequestedId = rawRequested;
  let autoRouted = false;
  let routingReason: string | undefined;
  let orchestratedBy: string | undefined;
  let orchestratorSource: 'llm' | 'heuristic' | undefined;
  let modelRemapReason: string | undefined;

  if (isAutoRequested && availableProviders) {
    const lastPrompt =
      [...options.messages].reverse().find((m) => m.role === 'user')?.content ??
      '';
    const { classifyPromptWithOrchestrator } = await import('./orchestrator');
    const picked = await classifyPromptWithOrchestrator({
      promptText: lastPrompt,
      attachments: options.attachments,
      tavilyEnabled: options.tavilyEnabled,
      routingPolicy: options.routingPolicy,
      availableProviders,
      customModels,
      orchestratorModelId: options.orchestratorModelId,
      userId: options.userId,
      abortSignal: options.abortSignal,
    });
    effectiveRequestedId = picked.modelId;
    routingReason = picked.reason;
    orchestratedBy = picked.orchestratedBy;
    orchestratorSource = picked.source;
    autoRouted = true;
  } else if (isRetiredModelId(rawRequested)) {
    const remappedId = normalizeModelId(rawRequested);
    const remappedDef = getModelById(remappedId, customModels);
    modelRemapReason = `Model "${rawRequested}" is retired; automatically routed to ${remappedDef?.name ?? remappedId}.`;
    effectiveRequestedId = remappedId;
  }

  const exactModel =
    getModelById(effectiveRequestedId, customModels) ??
    inferLiveModelFromSlug(effectiveRequestedId);
  if (!exactModel && !modelRemapReason) {
    modelRemapReason = `Model "${rawRequested}" is not available in the active catalog; fell back to ${getModelById(DEFAULT_MODEL_ID)?.name ?? DEFAULT_MODEL_ID}.`;
  }

  const primaryModel =
    exactModel && !exactModel.isAutoRoute
      ? exactModel
      : getModelById(DEFAULT_MODEL_ID)!;

  const hasToolRequirements = Boolean(
    options.requireTools && options.tools && Object.keys(options.tools).length > 0
  );
  let toolRerouteReason: string | undefined;

  const estimatedPromptTokens =
    Math.ceil((options.systemPrompt?.length ?? 0) / 4) +
    options.messages.reduce((sum, m) => sum + Math.ceil(m.content.length / 4), 0);
  const requiresVision = (options.attachments ?? []).some((a) =>
    a.type.startsWith('image/')
  );

  const seen = new Set<string>([primaryModel.id]);
  const fallbackModels: ModelDefinition[] = [];
  for (const candidate of [
    ...getFallbackChain(primaryModel.id),
    ...MODEL_CATALOG.filter((m) => m.modes.includes('chat') && !m.isAutoRoute),
    ...customModels.map(customModelToDefinition),
  ]) {
    if (!candidate || candidate.isAutoRoute || seen.has(candidate.id)) continue;
    if (!candidate.modes.includes('chat')) continue;
    seen.add(candidate.id);
    fallbackModels.push(candidate);
  }

  // Order fallback models by capability match: sufficient context window + vision/tool parity first
  const scoredFallbacks = fallbackModels.map((candidate, index) => {
    let score = 0;
    if (candidate.contextWindow >= estimatedPromptTokens) score += 4;
    if (!requiresVision || candidate.supportsVision) score += 2;
    if (!hasToolRequirements || modelSupportsTools(candidate)) score += 2;
    return { candidate, score, index };
  });
  scoredFallbacks.sort((a, b) => b.score - a.score || a.index - b.index);

  let candidates = [primaryModel, ...scoredFallbacks.map((item) => item.candidate)];
  if (hasToolRequirements && !modelSupportsTools(primaryModel)) {
    toolRerouteReason = `${primaryModel.name} does not support tool calling; rerouted to a tool-capable model.`;
    candidates = candidates.filter((candidate) => modelSupportsTools(candidate));
  }

  const distinctKeyRequests = new Map<
    string,
    { provider: AIProvider; customProviderId?: string }
  >();
  for (const candidate of candidates) {
    const lookupKey = `${candidate.provider}:${candidate.customProviderId ?? ''}`;
    if (!distinctKeyRequests.has(lookupKey)) {
      distinctKeyRequests.set(lookupKey, {
        provider: candidate.provider,
        customProviderId: candidate.customProviderId,
      });
    }
  }
  const resolvedKeyEntries = await Promise.all(
    Array.from(distinctKeyRequests.entries()).map(async ([k, req]) => [
      k,
      await resolveProviderApiKey(
        req.provider,
        options.userId,
        req.customProviderId
      ),
    ] as const)
  );
  const resolvedKeyMap = new Map(resolvedKeyEntries);

  const factory = options.streamFactory ?? defaultStreamFactory;
  const errors: string[] = [];
  if (modelRemapReason) {
    errors.push(modelRemapReason);
  }
  if (toolRerouteReason) {
    errors.push(toolRerouteReason);
  }
  let attemptedLiveProvider = false;
  let attemptedFailureCount = 0;
  let firstFailedModelDef: ModelDefinition | null = null;
  let firstFailureCode: string | undefined;
  let firstRawFailureMessage: string | undefined;
  const firstTokenTimeoutMs =
    options.firstTokenTimeoutMs ?? PRE_FIRST_TOKEN_TIMEOUT_MS;

  const formatCatalogContextLabel = (contextWindow: number): string => {
    if (contextWindow >= 1_000_000) {
      return `${Math.round(contextWindow / 1_000_000)}M-context`;
    }
    return `${Math.round(contextWindow / 1000)}K-context`;
  };

  const alignRoutingReasonToCatalog = (
    reason: string | undefined,
    modelDef: ModelDefinition
  ): string | undefined => {
    if (!reason) return reason;
    return reason.replace(/\b(\d+(?:\.\d+)?)([MK])-context\b/gi, (match, numStr, unit) => {
      const claimed =
        Number(numStr) * (String(unit).toUpperCase() === 'M' ? 1_000_000 : 1_000);
      if (Number.isFinite(claimed) && claimed > modelDef.contextWindow) {
        return formatCatalogContextLabel(modelDef.contextWindow);
      }
      return match;
    });
  };

  for (let candidateIdx = 0; candidateIdx < candidates.length; candidateIdx += 1) {
    const candidate = candidates[candidateIdx];
    if (options.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const lookupKey = `${candidate.provider}:${candidate.customProviderId ?? ''}`;
    const resolvedKey = resolvedKeyMap.get(lookupKey) ?? null;

    if (!resolvedKey) {
      continue;
    }

    // Validate custom endpoint via DNS SSRF guard before opening live connection
    if (candidate.provider === 'custom' && candidate.customBaseUrl && !options.streamFactory) {
      const ssrf = await validateProviderBaseUrlStrict(candidate.customBaseUrl);
      if (!ssrf.valid) {
        errors.push(`${candidate.id}: ${ssrf.error ?? 'Blocked custom URL'}`);
        continue;
      }
    }

    attemptedLiveProvider = true;
    // Retry primary model once with short backoff on transient upstream 5xx (live calls only)
    const maxAttempts = candidateIdx === 0 && !options.streamFactory ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      if (attempt > 0) {
        if (options.abortSignal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        await new Promise((resolve) => setTimeout(resolve, 450));
      }

      const timeoutOnlyController = options.abortSignal
        ? null
        : new AbortController();
      const candidateAbortSignal =
        options.abortSignal ?? timeoutOnlyController!.signal;
      const firstTokenTimer = setTimeout(() => {
        timeoutOnlyController?.abort(
          new DOMException(
            `Pre-first-token timeout after ${firstTokenTimeoutMs}ms`,
            'TimeoutError'
          )
        );
      }, firstTokenTimeoutMs);

      try {
        const modelMessages = buildModelMessages(
          options.messages,
          candidate,
          options.attachments
        );
        const { tools: effectiveTools } = resolveEffectiveToolsForModel({
          modelDef: candidate,
          tools: options.tools,
        });

        const execution = factory({
          modelDef: candidate,
          apiKey: resolvedKey.apiKey,
          systemPrompt: options.systemPrompt,
          messages: modelMessages,
          routerMessages: options.messages,
          attachments: options.attachments,
          tools: effectiveTools,
          temperature: options.temperature,
          maxOutputTokens: options.maxOutputTokens,
          topP: options.topP,
          abortSignal: candidateAbortSignal,
        });

        const primedStream = await primeFirstChunk(
          execution.textStream,
          candidateAbortSignal,
          firstTokenTimeoutMs,
          () => clearTimeout(firstTokenTimer)
        );
        clearTimeout(firstTokenTimer);

        const fallbackUsed =
          attemptedFailureCount > 0 ||
          Boolean(toolRerouteReason) ||
          (candidate.id !== options.requestedModelId && !autoRouted);
        const rawFallbackError = errors.length > 0 ? sanitizeProviderError(errors.join('; ')) : undefined;
        const failedModelName = firstFailedModelDef?.name ?? primaryModel.name;
        const failedModelId = firstFailedModelDef?.id ?? primaryModel.id;
        const failureCode = firstFailureCode ?? (rawFallbackError ? parseRawErrorMessage(rawFallbackError).code : '5xx');
        const capabilityWarning =
          fallbackUsed && candidate.contextWindow < estimatedPromptTokens
            ? `${candidate.name} has a ${formatCatalogContextLabel(candidate.contextWindow)} window, smaller than this prompt (~${Math.max(1, Math.round(estimatedPromptTokens / 1000))}K tok).`
            : fallbackUsed && requiresVision && !candidate.supportsVision
              ? `${candidate.name} does not support image inputs; visual attachments were omitted.`
              : undefined;

        const verifiedRoutingReason = fallbackUsed
          ? formatFallbackRoutingReason({ failedModelName, failureCode })
          : alignRoutingReasonToCatalog(routingReason, candidate);

        const formattedFallbackReason = fallbackUsed
          ? modelRemapReason || toolRerouteReason
            ? sanitizeProviderError(modelRemapReason || toolRerouteReason || '')
            : formatFriendlyFallbackMessage({
                failedModelName,
                resolvedModelName: candidate.name,
                failureCode,
                rawError: firstRawFailureMessage ?? rawFallbackError,
                restarted: attemptedFailureCount > 0,
                capabilityWarning,
              })
          : undefined;

        const routing: RoutingMetadata = fallbackUsed
          ? {
              model: candidate.id,
              reason: verifiedRoutingReason ?? formatFallbackRoutingReason({ failedModelName, failureCode }),
              status: 'fallback',
              failedModel: failedModelId,
              failureCode,
              capabilityWarning,
              restarted: attemptedFailureCount > 0,
            }
          : {
              model: candidate.id,
              reason:
                verifiedRoutingReason ??
                `${formatCatalogContextLabel(candidate.contextWindow)} direct response`,
              status: 'routed',
            };

        return {
          modelId: candidate.id,
          requestedModelId: options.requestedModelId,
          provider: candidate.provider,
          fallbackUsed,
          failedModelId: fallbackUsed ? failedModelId : undefined,
          failureCode: fallbackUsed ? failureCode : undefined,
          rawFallbackError: fallbackUsed ? rawFallbackError : undefined,
          restarted: fallbackUsed ? attemptedFailureCount > 0 : undefined,
          capabilityWarning,
          routing,
          autoRouted,
          routingReason: verifiedRoutingReason,
          routingPolicy: autoRouted
            ? (options.routingPolicy ?? 'best_quality')
            : undefined,
          orchestratedBy,
          orchestratorSource,
          fallbackReason: formattedFallbackReason,
          keySource: resolvedKey.source,
          textStream: primedStream,
          getUsage: execution.getUsage,
        };
      } catch (err) {
        clearTimeout(firstTokenTimer);
        if (options.abortSignal?.aborted) {
          throw err;
        }
        const classified = classifyFallbackError(err);
        const rawMsg = sanitizeProviderError(
          err instanceof Error ? err.message : 'Provider call failed'
        );
        const parsedErr = parseRawErrorMessage(rawMsg);
        const shouldRetrySameModel =
          attempt + 1 < maxAttempts && classified.category === 'upstream_5xx';
        if (shouldRetrySameModel) {
          continue;
        }
        attemptedFailureCount += 1;
        if (!firstFailedModelDef) {
          firstFailedModelDef = candidate;
          firstFailureCode =
            classified.category === 'rate_limited'
              ? '429'
              : classified.category === 'quota_exceeded'
                ? '402'
                : classified.category === 'timeout'
                  ? 'TIMEOUT'
                  : classified.category === 'upstream_5xx'
                    ? parsedErr.code || '5xx'
                    : parsedErr.code || 'ERROR';
          firstRawFailureMessage = rawMsg;
        }
        const detail =
          classified.category === 'capability_or_request'
            ? rawMsg
            : `${classified.label} (${rawMsg})`;
        errors.push(`${candidate.id}: ${detail}`);
        break;
      }
    }
  }

  if (!attemptedLiveProvider) {
    const disallowImplicitMock =
      options.demoPreviewMode === false ||
      (process.env.NODE_ENV === 'production' && options.demoPreviewMode !== true);
    if (disallowImplicitMock) {
      throw new MissingApiKeyError(
        `No API key configured for ${primaryModel.name}. Add your BYOK key in Settings or toggle Demo Preview Mode.`
      );
    }
    const mock = createMockStream({
      modelDef: primaryModel,
      requestedModelId: options.requestedModelId,
      autoRouted,
      routingReason,
      routingPolicy: autoRouted
        ? (options.routingPolicy ?? 'best_quality')
        : undefined,
      systemPrompt: options.systemPrompt,
      messages: options.messages,
      attachments: options.attachments,
      abortSignal: options.abortSignal,
    });
    const withOrchestrator: StreamExecutionResult = orchestratedBy
      ? { ...mock, orchestratedBy, orchestratorSource }
      : mock;
    if (modelRemapReason) {
      return {
        ...withOrchestrator,
        fallbackUsed: true,
        fallbackReason: modelRemapReason,
      };
    }
    return withOrchestrator;
  }

  throw new Error(
    `All configured AI providers failed (${sanitizeProviderError(errors.join(' | '))})`
  );
}

export async function testProviderConnection(params: {
  userId: string;
  provider:
    | 'gemini'
    | 'anthropic'
    | 'openai'
    | 'openrouter'
    | 'groq'
    | 'mistral'
    | 'cohere'
    | 'tavily'
    | 'kling'
    | 'custom';
  rawApiKey?: string;
  customProviderId?: string;
  customBaseUrl?: string;
  customModelSlug?: string;
}): Promise<{
  ok: boolean;
  status: 'valid' | 'invalid' | 'rate_limited';
  latencyMs: number;
  message: string;
}> {
  const startedAt = Date.now();
  try {
    if (params.provider === 'tavily') {
      const key =
        params.rawApiKey?.trim() ||
        (await getDecryptedUserApiKey(params.userId, 'tavily')) ||
        process.env.TAVILY_API_KEY;
      if (!isUsableKey(key)) {
        return {
          ok: false,
          status: 'invalid',
          latencyMs: Date.now() - startedAt,
          message: 'No Tavily API key configured.',
        };
      }
      const response = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: key,
          query: 'test',
          max_results: 1,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        if (response.status === 429) {
          return {
            ok: false,
            status: 'rate_limited',
            latencyMs: Date.now() - startedAt,
            message: 'Rate-Limited (HTTP 429) from Tavily.',
          };
        }
        throw new Error(`Tavily HTTP ${response.status}`);
      }
      return {
        ok: true,
        status: 'valid',
        latencyMs: Date.now() - startedAt,
        message: 'Tavily web search verified.',
      };
    }

    if (params.provider === 'kling') {
      return validateKlingCredentials({
        userId: params.userId,
        rawApiKey: params.rawApiKey,
      });
    }

    if (params.provider === 'custom') {
      const baseUrl = params.customBaseUrl;
      if (!baseUrl) {
        return {
          ok: false,
          status: 'invalid',
          latencyMs: Date.now() - startedAt,
          message: 'Custom provider base URL is required.',
        };
      }
      const key =
        params.rawApiKey?.trim() ||
        (params.customProviderId
          ? await getDecryptedCustomProviderKey(
              params.userId,
              params.customProviderId
            )
          : null) ||
        'looma-local-key';

      return getProviderAdapter('custom').validateKey({
        apiKey: key,
        baseUrl,
        modelSlug: params.customModelSlug || 'gpt-6-luna',
      });
    }

    const resolved = params.rawApiKey?.trim()
      ? { apiKey: params.rawApiKey.trim() }
      : await resolveProviderApiKey(params.provider, params.userId);
    if (!resolved) {
      return {
        ok: false,
        status: 'invalid',
        latencyMs: Date.now() - startedAt,
        message: `No ${params.provider} API key configured.`,
      };
    }

    return getProviderAdapter(params.provider).validateKey({
      apiKey: resolved.apiKey,
      modelSlug: params.customModelSlug,
    });
  } catch (err) {
    const msg = sanitizeProviderError(
      err instanceof Error ? err.message : 'Connection failed'
    );
    const isRateLimited = /\b429\b|rate.?limit|quota|too many/i.test(msg);
    return {
      ok: false,
      status: isRateLimited ? 'rate_limited' : 'invalid',
      latencyMs: Date.now() - startedAt,
      message: msg,
    };
  }
}
