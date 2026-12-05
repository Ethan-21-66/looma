import { type LanguageModel, type ModelMessage, generateText, streamText } from 'ai';
import { estimateCostUsd, modelSupportsTools } from '@/lib/ai/registry';
import {
  type ApiErrorPayload,
  normalizeProviderError,
} from '@/lib/api/errors';
import type {
  AIProvider,
  AttachmentRef,
  LiveFetchedModel,
  ModelDefinition,
  TokenUsage,
} from '@/types/ai';

export interface RouterChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export type AiSdkToolSet = Parameters<typeof streamText>[0]['tools'];

export interface AdapterStreamParams {
  modelDef: ModelDefinition;
  apiKey: string;
  systemPrompt?: string;
  messages: ModelMessage[];
  routerMessages: RouterChatMessage[];
  attachments?: AttachmentRef[];
  tools?: AiSdkToolSet;
  temperature?: number;
  maxOutputTokens?: number;
  topP?: number;
  abortSignal?: AbortSignal;
}

export interface AdapterStreamHandle {
  textStream: AsyncIterable<string>;
  getUsage: () => Promise<TokenUsage>;
}

export interface AdapterCompleteResult {
  text: string;
  usage: TokenUsage;
}

export interface AdapterValidateKeyResult {
  ok: boolean;
  status: 'valid' | 'invalid' | 'rate_limited';
  latencyMs: number;
  message: string;
}

export interface AdapterListModelsParams {
  apiKey: string;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface AdapterValidateKeyParams {
  apiKey: string;
  baseUrl?: string;
  modelSlug?: string;
  signal?: AbortSignal;
}

export interface RawProviderUsage {
  inputTokens?: number | null;
  outputTokens?: number | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  cachedTokens?: number | null;
  reasoningTokens?: number | null;
  inputTokenDetails?: {
    cacheReadTokens?: number | null;
    noCacheTokens?: number | null;
  };
  outputTokenDetails?: {
    reasoningTokens?: number | null;
  };
}

export interface ProviderAdapter {
  readonly provider: Exclude<AIProvider, 'kling'>;
  listModels(params: AdapterListModelsParams): Promise<LiveFetchedModel[]>;
  validateKey(params: AdapterValidateKeyParams): Promise<AdapterValidateKeyResult>;
  stream(params: AdapterStreamParams): AdapterStreamHandle;
  complete(params: AdapterStreamParams): Promise<AdapterCompleteResult>;
  normalizeError(err: unknown, requestId?: string): ApiErrorPayload;
  extractUsage(
    modelId: string,
    raw: RawProviderUsage,
    fallback?: { promptChars?: number; completionChars?: number }
  ): TokenUsage;
}

export function extractStandardUsage(
  modelId: string,
  raw: RawProviderUsage,
  fallback?: { promptChars?: number; completionChars?: number }
): TokenUsage {
  const fallbackIn = Math.max(
    12,
    Math.ceil((fallback?.promptChars ?? 0) / 4)
  );
  const fallbackOut = Math.max(
    1,
    Math.ceil((fallback?.completionChars ?? 0) / 4)
  );

  const promptTokens =
    raw.inputTokens ?? raw.promptTokens ?? fallbackIn;
  const completionTokens =
    raw.outputTokens ?? raw.completionTokens ?? fallbackOut;
  const cachedTokens =
    raw.cachedTokens ?? raw.inputTokenDetails?.cacheReadTokens ?? undefined;
  const reasoningTokens =
    raw.reasoningTokens ?? raw.outputTokenDetails?.reasoningTokens ?? undefined;

  return {
    promptTokens: Math.max(0, promptTokens),
    completionTokens: Math.max(0, completionTokens),
    ...(typeof cachedTokens === 'number' && cachedTokens > 0
      ? { cachedTokens }
      : {}),
    ...(typeof reasoningTokens === 'number' && reasoningTokens > 0
      ? { reasoningTokens }
      : {}),
    estimatedCostUsd: estimateCostUsd(modelId, promptTokens, completionTokens, {
      cachedTokens: cachedTokens ?? undefined,
      reasoningTokens: reasoningTokens ?? undefined,
    }),
  };
}

export function createAiSdkStreamHandle(params: {
  model: LanguageModel;
  streamParams: AdapterStreamParams;
}): AdapterStreamHandle {
  const { model, streamParams } = params;
  const {
    modelDef,
    systemPrompt,
    messages,
    tools,
    temperature,
    maxOutputTokens,
    topP,
    abortSignal,
  } = streamParams;

  const effectiveTools =
    tools && Object.keys(tools).length > 0 && modelSupportsTools(modelDef)
      ? tools
      : undefined;

  let streamError: unknown = null;
  let emittedChars = 0;

  const result = streamText({
    model,
    system: systemPrompt,
    messages,
    ...(effectiveTools ? { tools: effectiveTools } : {}),
    maxRetries: 0,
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
      await result.usage;
      throw new Error(`${modelDef.name} generated no output.`);
    }
  }

  return {
    textStream: trackedTextStream(),
    getUsage: async () => {
      try {
        const usage = await result.usage;
        return extractStandardUsage(modelDef.id, usage as RawProviderUsage, {
          promptChars: systemPrompt?.length ?? 0,
          completionChars: emittedChars,
        });
      } catch {
        return extractStandardUsage(
          modelDef.id,
          {},
          {
            promptChars: systemPrompt?.length ?? 0,
            completionChars: emittedChars,
          }
        );
      }
    },
  };
}

export async function runAiSdkComplete(params: {
  model: LanguageModel;
  completeParams: AdapterStreamParams;
}): Promise<AdapterCompleteResult> {
  const { model, completeParams } = params;
  const {
    modelDef,
    systemPrompt,
    messages,
    tools,
    temperature,
    maxOutputTokens,
    topP,
    abortSignal,
  } = completeParams;

  const effectiveTools =
    tools && Object.keys(tools).length > 0 && modelSupportsTools(modelDef)
      ? tools
      : undefined;

  const result = await generateText({
    model,
    system: systemPrompt,
    messages,
    ...(effectiveTools ? { tools: effectiveTools } : {}),
    maxRetries: 0,
    ...(typeof temperature === 'number' ? { temperature } : {}),
    ...(typeof maxOutputTokens === 'number' ? { maxOutputTokens } : {}),
    ...(typeof topP === 'number' ? { topP } : {}),
    abortSignal,
  });

  return {
    text: result.text,
    usage: extractStandardUsage(modelDef.id, result.usage as RawProviderUsage, {
      promptChars: systemPrompt?.length ?? 0,
      completionChars: result.text.length,
    }),
  };
}

export async function validateAiSdkStreamProbe(params: {
  model: LanguageModel;
  provider: Exclude<AIProvider, 'kling'>;
  label: string;
  signal?: AbortSignal;
}): Promise<AdapterValidateKeyResult> {
  const startedAt = Date.now();
  try {
    const streamRes = streamText({
      model: params.model,
      prompt: 'Reply with OK',
      maxOutputTokens: 8,
      maxRetries: 0,
      abortSignal: params.signal ?? AbortSignal.timeout(8000),
    });
    let text = '';
    for await (const chunk of streamRes.textStream) {
      text += chunk;
      if (text.length >= 2) break;
    }
    if (!text) {
      throw new Error(`${params.label} returned empty stream.`);
    }
    return {
      ok: true,
      status: 'valid',
      latencyMs: Date.now() - startedAt,
      message: `${params.label} responded cleanly.`,
    };
  } catch (err) {
    const normalized = normalizeProviderError(err, { provider: params.provider });
    return {
      ok: false,
      status: normalized.code === 'RATE_LIMITED' ? 'rate_limited' : 'invalid',
      latencyMs: Date.now() - startedAt,
      message: normalized.message,
    };
  }
}
