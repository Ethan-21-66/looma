import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { type LanguageModel, type ModelMessage, streamText } from 'ai';
import { getDecryptedUserApiKey } from '@/lib/db/queries';
import type {
  AIProvider,
  AttachmentRef,
  ModelDefinition,
  TokenUsage,
} from '@/types/ai';
import type { ApiKeyProvider } from '@/types/database';
import {
  DEFAULT_MODEL_ID,
  estimateCostUsd,
  getFallbackChain,
  getModelById,
} from './registry';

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
  keySource: 'byok' | 'env' | 'mock';
  textStream: AsyncIterable<string>;
  getUsage: () => Promise<TokenUsage>;
}

export type StreamFactory = (params: {
  modelDef: ModelDefinition;
  apiKey: string;
  systemPrompt?: string;
  messages: ModelMessage[];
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

export async function resolveProviderApiKey(
  provider: AIProvider,
  userId?: string | null
): Promise<ResolvedApiKey | null> {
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

export function buildLanguageModel(
  modelDef: ModelDefinition,
  apiKey: string
): LanguageModel {
  switch (modelDef.provider) {
    case 'gemini': {
      const google = createGoogle({ apiKey });
      return google(modelDef.id);
    }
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
      });
      return openrouter.chatModel(modelDef.id);
    }
    default:
      throw new Error(`Provider ${modelDef.provider} does not support text chat.`);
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

function defaultStreamFactory({
  modelDef,
  apiKey,
  systemPrompt,
  messages,
  abortSignal,
}: Parameters<StreamFactory>[0]): ReturnType<StreamFactory> {
  const model = buildLanguageModel(modelDef, apiKey);
  const result = streamText({
    model,
    system: systemPrompt,
    messages,
    abortSignal,
  });

  return {
    textStream: result.textStream,
    getUsage: async () => {
      const usage = await result.usage;
      const promptTokens = usage.inputTokens ?? 0;
      const completionTokens = usage.outputTokens ?? 0;
      return {
        promptTokens,
        completionTokens,
        estimatedCostUsd: estimateCostUsd(
          modelDef.id,
          promptTokens,
          completionTokens
        ),
      };
    },
  };
}

function createMockStream(params: {
  modelDef: ModelDefinition;
  requestedModelId: string;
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
    `To stream live completions from ${params.modelDef.name}, add your provider key in \`looma/.env.local\` or configure a BYOK key in Settings.`,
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
  iterable: AsyncIterable<string>
): Promise<AsyncIterable<string>> {
  const iterator = iterable[Symbol.asyncIterator]();
  const first = await iterator.next();

  async function* replay(): AsyncIterable<string> {
    if (!first.done) {
      yield first.value;
    }
    while (true) {
      const next = await iterator.next();
      if (next.done) break;
      yield next.value;
    }
  }

  return replay();
}

export async function streamWithFallback(options: {
  requestedModelId: string;
  userId?: string | null;
  systemPrompt?: string;
  messages: RouterMessage[];
  attachments?: AttachmentRef[];
  abortSignal?: AbortSignal;
  streamFactory?: StreamFactory;
}): Promise<StreamExecutionResult> {
  const primaryModel =
    getModelById(options.requestedModelId) ?? getModelById(DEFAULT_MODEL_ID)!;
  const candidates = [primaryModel, ...getFallbackChain(primaryModel.id)].filter(
    (model) => model.modes.includes('chat')
  );

  const factory = options.streamFactory ?? defaultStreamFactory;
  const errors: string[] = [];
  let attemptedLiveProvider = false;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const resolvedKey = await resolveProviderApiKey(
      candidate.provider,
      options.userId
    );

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
        abortSignal: options.abortSignal,
      });

      const primedStream = await primeFirstChunk(execution.textStream);
      const fallbackUsed = candidate.id !== primaryModel.id;

      return {
        modelId: candidate.id,
        requestedModelId: primaryModel.id,
        provider: candidate.provider,
        fallbackUsed,
        fallbackReason: fallbackUsed
          ? errors.join('; ') || `Primary model ${primaryModel.id} unavailable`
          : undefined,
        keySource: resolvedKey.source,
        textStream: primedStream,
        getUsage: execution.getUsage,
      };
    } catch (err) {
      if (options.abortSignal?.aborted) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Provider call failed';
      errors.push(`${candidate.id}: ${message}`);
    }
  }

  if (!attemptedLiveProvider) {
    return createMockStream({
      modelDef: primaryModel,
      requestedModelId: primaryModel.id,
      systemPrompt: options.systemPrompt,
      messages: options.messages,
      attachments: options.attachments,
      abortSignal: options.abortSignal,
    });
  }

  throw new Error(
    `All configured AI providers failed (${errors.join(' | ')})`
  );
}
