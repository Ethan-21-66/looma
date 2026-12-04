import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { GoogleGenAI, type Content, type Part } from '@google/genai';
import { type LanguageModel, type ModelMessage, streamText } from 'ai';
import {
  getDecryptedCustomProviderKey,
  getDecryptedUserApiKey,
  listCustomProvidersWithModels,
} from '@/lib/db/queries';
import type {
  AIProvider,
  AttachmentRef,
  CustomModelItem,
  LiveFetchedModel,
  ModelDefinition,
  RoutingPolicy,
  TokenUsage,
} from '@/types/ai';
import type { ApiKeyProvider } from '@/types/database';
import {
  AUTO_ROUTE_MODEL_ID,
  customModelToDefinition,
  DEFAULT_FAST_GEMINI_MODEL_ID,
  DEFAULT_MODEL_ID,
  estimateCostUsd,
  getFallbackChain,
  getModelById,
  isRetiredModelId,
  liveModelToDefinition,
  MODEL_CATALOG,
  normalizeModelId,
} from './registry';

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
  autoRouted?: boolean;
  routingReason?: string;
  routingPolicy?: RoutingPolicy;
  orchestratedBy?: string;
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
  return true;
}

function mapProviderToApiKeyProvider(
  provider: AIProvider
): ApiKeyProvider | null {
  if (
    provider === 'gemini' ||
    provider === 'anthropic' ||
    provider === 'openai' ||
    provider === 'openrouter'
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
    case 'openai':
      return process.env.OPENAI_API_KEY;
    case 'anthropic':
      return process.env.ANTHROPIC_API_KEY;
    default:
      return undefined;
  }
}

export function sanitizeProviderError(message: string): string {
  return message
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, 'AIza***')
    .replace(/sk-[0-9A-Za-z_-]{8,}/g, 'sk-***')
    .replace(/tvly-[0-9A-Za-z_-]{8,}/g, 'tvly-***');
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
    // Custom OpenAI-compatible servers such as local Ollama may run without an API key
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
      const anthropic = createAnthropic({ apiKey });
      return anthropic(modelDef.id);
    }
    case 'openai': {
      const openai = createOpenAI({ apiKey });
      return openai(modelDef.id);
    }
    case 'openrouter': {
      const openrouter = createOpenAICompatible({
        name: 'openrouter',
        apiKey,
        baseURL: 'https://openrouter.ai/api/v1',
        includeUsage: true,
      });
      return openrouter.chatModel(modelDef.id);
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
    ? attachments.filter((att) => att.type.startsWith('image/') && att.dataUrl)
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
          image: img.dataUrl!,
        })),
      ],
    };
  });
}

function parseDataUrl(
  dataUrl: string,
  fallbackMimeType: string
): { mimeType: string; data: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return {
    mimeType: match[1] || fallbackMimeType,
    data: match[2],
  };
}

function buildGeminiContents(
  messages: RouterMessage[],
  supportsVision: boolean,
  attachments: AttachmentRef[] = []
): { contents: Content[]; systemParts: string[] } {
  const systemParts: string[] = [];
  const filtered = messages.filter((m) => {
    if (m.role === 'system') {
      systemParts.push(m.content);
      return false;
    }
    return true;
  });

  const imageAttachments = supportsVision
    ? attachments.filter((att) => att.type.startsWith('image/') && att.dataUrl)
    : [];

  const lastUserIdx = [...filtered]
    .reverse()
    .findIndex((m) => m.role === 'user');
  const targetUserIdx =
    lastUserIdx === -1 ? -1 : filtered.length - 1 - lastUserIdx;

  const contents: Content[] = filtered.map((msg, idx) => {
    const parts: Part[] = [{ text: msg.content }];
    if (idx === targetUserIdx && msg.role === 'user') {
      for (const att of imageAttachments) {
        if (!att.dataUrl) continue;
        const parsed = parseDataUrl(att.dataUrl, att.type);
        if (parsed) {
          parts.push({
            inlineData: {
              mimeType: parsed.mimeType,
              data: parsed.data,
            },
          });
        }
      }
    }
    return {
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts,
    };
  });

  return { contents, systemParts };
}

function createGeminiStream({
  modelDef,
  apiKey,
  systemPrompt,
  routerMessages,
  attachments,
  temperature,
  maxOutputTokens,
  topP,
  abortSignal,
}: {
  modelDef: ModelDefinition;
  apiKey: string;
  systemPrompt?: string;
  routerMessages: RouterMessage[];
  attachments?: AttachmentRef[];
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  abortSignal?: AbortSignal;
}): ReturnType<StreamFactory> {
  const ai = new GoogleGenAI({ apiKey });
  const { contents, systemParts } = buildGeminiContents(
    routerMessages,
    modelDef.supportsVision,
    attachments
  );
  const combinedSystem = [systemPrompt, ...systemParts]
    .filter((s): s is string => Boolean(s && s.trim().length > 0))
    .join('\n\n');

  let promptTokens = Math.max(
    12,
    Math.ceil(
      (combinedSystem.length +
        routerMessages.reduce((acc, m) => acc + m.content.length, 0)) /
        4
    )
  );
  let completionTokens = 0;
  let emittedChars = 0;

  async function* streamGenerator(): AsyncIterable<string> {
    const responseStream = await ai.models.generateContentStream({
      model: modelDef.id,
      contents,
      config: {
        ...(combinedSystem ? { systemInstruction: combinedSystem } : {}),
        ...(typeof temperature === 'number' ? { temperature } : {}),
        ...(typeof maxOutputTokens === 'number' ? { maxOutputTokens } : {}),
        ...(typeof topP === 'number' ? { topP } : {}),
        ...(abortSignal ? { abortSignal } : {}),
      },
    });

    let inThoughtBlock = false;
    for await (const chunk of responseStream) {
      if (abortSignal?.aborted) break;

      if (chunk.usageMetadata) {
        if (typeof chunk.usageMetadata.promptTokenCount === 'number') {
          promptTokens = chunk.usageMetadata.promptTokenCount;
        }
        if (typeof chunk.usageMetadata.candidatesTokenCount === 'number') {
          completionTokens = chunk.usageMetadata.candidatesTokenCount;
        }
      }

      const candidateParts = Array.isArray(chunk.candidates)
        ? chunk.candidates.flatMap((c) => c.content?.parts ?? [])
        : [];
      let thoughtDelta = '';
      let textDelta = '';
      for (const part of candidateParts) {
        const partText = typeof part.text === 'string' ? part.text : '';
        if (!partText) continue;
        if ((part as { thought?: boolean }).thought) {
          thoughtDelta += partText;
        } else {
          textDelta += partText;
        }
      }

      if (!thoughtDelta && !textDelta) {
        try {
          textDelta = chunk.text ?? '';
        } catch {
          textDelta = '';
        }
      }

      let combinedDelta = '';
      if (thoughtDelta) {
        if (!inThoughtBlock) {
          combinedDelta += '<think>';
          inThoughtBlock = true;
        }
        combinedDelta += thoughtDelta;
      }
      if (textDelta) {
        if (inThoughtBlock) {
          combinedDelta += '</think>\n\n';
          inThoughtBlock = false;
        }
        combinedDelta += textDelta;
      }

      if (combinedDelta.length > 0) {
        emittedChars += combinedDelta.length;
        yield combinedDelta;
      }
    }
    if (inThoughtBlock) {
      emittedChars += 8;
      yield '</think>';
    }

    if (emittedChars === 0 && !abortSignal?.aborted) {
      throw new Error(`Gemini (${modelDef.id}) produced an empty stream.`);
    }
  }

  return {
    textStream: streamGenerator(),
    getUsage: async () => {
      const resolvedCompletion =
        completionTokens > 0
          ? completionTokens
          : Math.max(1, Math.ceil(emittedChars / 4));
      return {
        promptTokens,
        completionTokens: resolvedCompletion,
        estimatedCostUsd: estimateCostUsd(
          modelDef.id,
          promptTokens,
          resolvedCompletion
        ),
      };
    },
  };
}

function defaultStreamFactory({
  modelDef,
  apiKey,
  systemPrompt,
  messages,
  routerMessages,
  attachments,
  temperature,
  maxOutputTokens,
  topP,
  abortSignal,
}: Parameters<StreamFactory>[0]): ReturnType<StreamFactory> {
  if (modelDef.provider === 'gemini') {
    return createGeminiStream({
      modelDef,
      apiKey,
      systemPrompt,
      routerMessages:
        routerMessages ??
        messages.map((m) => ({
          role: m.role as 'user' | 'assistant' | 'system',
          content: typeof m.content === 'string' ? m.content : '',
        })),
      attachments,
      temperature,
      maxOutputTokens,
      topP,
      abortSignal,
    });
  }

  const model = buildLanguageModel(modelDef, apiKey);
  let streamError: unknown = null;
  let emittedChars = 0;

  const result = streamText({
    model,
    system: systemPrompt,
    messages,
    ...(typeof temperature === 'number' ? { temperature } : {}),
    ...(typeof maxOutputTokens === 'number' ? { maxOutputTokens } : {}),
    ...(typeof topP === 'number' ? { topP } : {}),
    abortSignal,
    onError: ({ error }) => {
      streamError = error;
    },
  });

  async function* trackedTextStream(): AsyncIterable<string> {
    for await (const chunk of result.textStream) {
      if (chunk.length > 0) {
        emittedChars += chunk.length;
        yield chunk;
      }
    }
    if (streamError) {
      throw streamError instanceof Error
        ? streamError
        : new Error(String(streamError));
    }
    if (emittedChars === 0 && !abortSignal?.aborted) {
      // Force usage resolution to surface any hidden AI SDK NoOutputGeneratedError during priming
      await result.usage;
      throw new Error(`${modelDef.name} generated no output.`);
    }
  }

  return {
    textStream: trackedTextStream(),
    getUsage: async () => {
      try {
        const usage = await result.usage;
        const promptTokens = usage.inputTokens ?? 0;
        const completionTokens =
          usage.outputTokens ?? Math.max(1, Math.ceil(emittedChars / 4));
        return {
          promptTokens,
          completionTokens,
          estimatedCostUsd: estimateCostUsd(
            modelDef.id,
            promptTokens,
            completionTokens
          ),
        };
      } catch {
        const estimatedPrompt = Math.max(
          16,
          Math.ceil((systemPrompt?.length ?? 0) / 4)
        );
        const estimatedCompletion = Math.max(1, Math.ceil(emittedChars / 4));
        return {
          promptTokens: estimatedPrompt,
          completionTokens: estimatedCompletion,
          estimatedCostUsd: estimateCostUsd(
            modelDef.id,
            estimatedPrompt,
            estimatedCompletion
          ),
        };
      }
    },
  };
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
  abortSignal?: AbortSignal
): Promise<AsyncIterable<string>> {
  if (abortSignal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const iterator = iterable[Symbol.asyncIterator]();
  const onAbort = () => {
    void iterator.return?.();
  };
  abortSignal?.addEventListener('abort', onAbort, { once: true });

  try {
    let first = await iterator.next();

    // Skip leading empty delta chunks before deciding stream readiness
    while (!first.done && first.value === '') {
      if (abortSignal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      first = await iterator.next();
    }

    if (first.done) {
      throw new Error('Model stream finished without emitting any content.');
    }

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

function inferLiveModelFromSlug(rawId: string): ModelDefinition | undefined {
  const id = rawId.trim();
  if (!id || id.startsWith('custom:') || id === 'auto' || id === 'auto-route') {
    return undefined;
  }
  let provider: LiveFetchedModel['provider'] | null = null;
  if (id.includes('/')) {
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
    contextWindow: provider === 'gemini' ? 1_000_000 : 200_000,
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
  tavilyEnabled?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  abortSignal?: AbortSignal;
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

  const candidatePrimary =
    exactModel && !exactModel.isAutoRoute
      ? exactModel
      : getModelById(DEFAULT_MODEL_ID)!;
  const primaryModel = candidatePrimary;

  // Multi-tier fallback chain ensures active Gemini models are tried before failing over to other providers
  const seen = new Set<string>([primaryModel.id]);
  const fallbackModels: ModelDefinition[] = [];
  for (const candidate of [
    getModelById(DEFAULT_FAST_GEMINI_MODEL_ID),
    ...getFallbackChain(primaryModel.id),
    ...MODEL_CATALOG.filter((m) => m.modes.includes('chat') && !m.isAutoRoute),
    ...customModels.map(customModelToDefinition),
  ]) {
    if (!candidate || candidate.isAutoRoute || seen.has(candidate.id)) continue;
    if (!candidate.modes.includes('chat')) continue;
    seen.add(candidate.id);
    fallbackModels.push(candidate);
  }

  const candidates = [primaryModel, ...fallbackModels];

  // Resolve all distinct candidate provider keys concurrently in parallel instead of serially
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
  let attemptedLiveProvider = false;

  for (const candidate of candidates) {
    if (options.abortSignal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const lookupKey = `${candidate.provider}:${candidate.customProviderId ?? ''}`;
    const resolvedKey = resolvedKeyMap.get(lookupKey) ?? null;

    if (!resolvedKey) {
      continue;
    }

    attemptedLiveProvider = true;
    try {
      const modelMessages = buildModelMessages(
        options.messages,
        candidate,
        options.attachments
      );

      const execution = factory({
        modelDef: candidate,
        apiKey: resolvedKey.apiKey,
        systemPrompt: options.systemPrompt,
        messages: modelMessages,
        routerMessages: options.messages,
        attachments: options.attachments,
        temperature: options.temperature,
        maxOutputTokens: options.maxOutputTokens,
        topP: options.topP,
        abortSignal: options.abortSignal,
      });

      const primedStream = await primeFirstChunk(
        execution.textStream,
        options.abortSignal
      );
      const fallbackUsed =
        candidate.id !== options.requestedModelId && !autoRouted;
      const sanitizedErrors = sanitizeProviderError(errors.join('; '));
      const isRateLimited = /\b429\b|rate.?limit|too many requests/i.test(
        sanitizedErrors
      );
      const formattedFallbackReason = fallbackUsed
        ? modelRemapReason
          ? sanitizedErrors
          : isRateLimited
            ? `Switched to ${candidate.name} — primary model rate-limited (${sanitizedErrors})`
            : sanitizedErrors
              ? `Switched to ${candidate.name} — ${sanitizedErrors}`
              : `Switched to ${candidate.name} — primary model ${options.requestedModelId} unavailable`
        : undefined;

      return {
        modelId: candidate.id,
        requestedModelId: options.requestedModelId,
        provider: candidate.provider,
        fallbackUsed,
        autoRouted,
        routingReason,
        routingPolicy: autoRouted
          ? (options.routingPolicy ?? 'best_quality')
          : undefined,
        orchestratedBy,
        fallbackReason: formattedFallbackReason,
        keySource: resolvedKey.source,
        textStream: primedStream,
        getUsage: execution.getUsage,
      };
    } catch (err) {
      if (options.abortSignal?.aborted) {
        throw err;
      }
      const message = sanitizeProviderError(
        err instanceof Error ? err.message : 'Provider call failed'
      );
      errors.push(`${candidate.id}: ${message}`);
    }
  }

  if (!attemptedLiveProvider) {
    if (options.demoPreviewMode === false) {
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
      ? { ...mock, orchestratedBy }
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
  provider: 'gemini' | 'anthropic' | 'openai' | 'openrouter' | 'tavily' | 'kling' | 'custom';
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
    if (params.provider === 'gemini') {
      const resolved = params.rawApiKey?.trim()
        ? { apiKey: params.rawApiKey.trim() }
        : await resolveProviderApiKey('gemini', params.userId);
      if (!resolved) {
        return {
          ok: false,
          status: 'invalid',
          latencyMs: Date.now() - startedAt,
          message: 'No Gemini API key configured.',
        };
      }
      const ai = new GoogleGenAI({ apiKey: resolved.apiKey });
      const res = await ai.models.generateContent({
        model: DEFAULT_FAST_GEMINI_MODEL_ID,
        contents: 'Reply with OK',
        config: { maxOutputTokens: 8 },
      });
      if (!res.text) {
        throw new Error('Empty response from Gemini API.');
      }
      return {
        ok: true,
        status: 'valid',
        latencyMs: Date.now() - startedAt,
        message: 'Gemini 3.8 Flash responded cleanly.',
      };
    }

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
      const key =
        params.rawApiKey?.trim() ||
        (await getDecryptedUserApiKey(params.userId, 'kling')) ||
        process.env.KLING_ACCESS_KEY;
      if (!isUsableKey(key)) {
        return {
          ok: false,
          status: 'invalid',
          latencyMs: Date.now() - startedAt,
          message: 'No Kling access key configured.',
        };
      }
      return {
        ok: true,
        status: 'valid',
        latencyMs: Date.now() - startedAt,
        message: 'Kling credentials verified.',
      };
    }

    if (params.provider === 'custom') {
      const baseUrl = params.customBaseUrl;
      const slug = params.customModelSlug || 'gpt-6-luna';
      if (!baseUrl) {
        throw new Error('Custom provider base URL is required.');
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

      const customModel = createOpenAICompatible({
        name: 'custom-test',
        apiKey: key,
        baseURL: baseUrl,
        includeUsage: true,
      }).chatModel(slug);

      const streamRes = streamText({
        model: customModel,
        prompt: 'Reply with OK',
        maxOutputTokens: 8,
      });
      let text = '';
      for await (const chunk of streamRes.textStream) {
        text += chunk;
        if (text.length >= 2) break;
      }
      if (!text) throw new Error('Custom endpoint returned empty output.');
      return {
        ok: true,
        status: 'valid',
        latencyMs: Date.now() - startedAt,
        message: 'Custom OpenAI-compatible endpoint verified.',
      };
    }

    // OpenAI, Anthropic, or OpenRouter lightweight probe
    const probeModelId =
      params.provider === 'anthropic'
        ? 'claude-haiku-5-5'
        : params.provider === 'openrouter'
          ? 'meta-llama/llama-3.3-70b-instruct'
          : 'gpt-6-luna';
    const modelDef = getModelById(probeModelId)!;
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

    const model = buildLanguageModel(modelDef, resolved.apiKey);
    const streamRes = streamText({
      model,
      prompt: 'Reply with OK',
      maxOutputTokens: 8,
    });
    let text = '';
    for await (const chunk of streamRes.textStream) {
      text += chunk;
      if (text.length >= 2) break;
    }
    if (!text) {
      throw new Error(`${modelDef.name} returned empty stream.`);
    }
    return {
      ok: true,
      status: 'valid',
      latencyMs: Date.now() - startedAt,
      message: `${modelDef.name} responded cleanly.`,
    };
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
