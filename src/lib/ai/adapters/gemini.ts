import { GoogleGenAI, type Content, type Part } from '@google/genai';
import {
  DEFAULT_FAST_GEMINI_MODEL_ID,
  isRetiredModelId,
} from '@/lib/ai/registry';
import { normalizeProviderError } from '@/lib/api/errors';
import type { AttachmentRef, LiveFetchedModel } from '@/types/ai';
import {
  type AdapterCompleteResult,
  type AdapterStreamHandle,
  type AdapterStreamParams,
  type ProviderAdapter,
  type RouterChatMessage,
  extractStandardUsage,
} from './types';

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
  messages: RouterChatMessage[],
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

export const geminiAdapter: ProviderAdapter = {
  provider: 'gemini',

  async listModels({ apiKey, signal }): Promise<LiveFetchedModel[]> {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models',
      {
        headers: { 'x-goog-api-key': apiKey },
        signal: signal ?? AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) {
      throw new Error(`Gemini models API returned HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        inputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };

    const models: LiveFetchedModel[] = [];
    for (const item of json.models ?? []) {
      const id = (item.name ?? '').replace(/^models\//, '');
      const supportsChat =
        item.supportedGenerationMethods?.includes('generateContent');
      if (
        !id ||
        !supportsChat ||
        isRetiredModelId(id) ||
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
    return models;
  },

  async validateKey({ apiKey, modelSlug }) {
    const startedAt = Date.now();
    try {
      const ai = new GoogleGenAI({ apiKey });
      const targetModel = modelSlug || DEFAULT_FAST_GEMINI_MODEL_ID;
      const res = await ai.models.generateContent({
        model: targetModel,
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
        message: 'Gemini 3.5 Flash responded cleanly.',
      };
    } catch (err) {
      const normalized = normalizeProviderError(err, { provider: 'gemini' });
      return {
        ok: false,
        status: normalized.code === 'RATE_LIMITED' ? 'rate_limited' : 'invalid',
        latencyMs: Date.now() - startedAt,
        message: normalized.message,
      };
    }
  },

  stream(params: AdapterStreamParams): AdapterStreamHandle {
    const {
      modelDef,
      apiKey,
      systemPrompt,
      routerMessages,
      attachments,
      temperature,
      maxOutputTokens,
      topP,
      abortSignal,
    } = params;

    const ai = new GoogleGenAI({ apiKey });
    const { contents, systemParts } = buildGeminiContents(
      routerMessages,
      modelDef.supportsVision,
      attachments
    );
    const combinedSystem = [systemPrompt, ...systemParts]
      .filter((s): s is string => Boolean(s && s.trim().length > 0))
      .join('\n\n');

    const promptChars =
      combinedSystem.length +
      routerMessages.reduce((acc, m) => acc + m.content.length, 0);

    let promptTokens = Math.max(12, Math.ceil(promptChars / 4));
    let completionTokens = 0;
    let cachedTokens = 0;
    let reasoningTokens = 0;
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
          if (typeof chunk.usageMetadata.cachedContentTokenCount === 'number') {
            cachedTokens = chunk.usageMetadata.cachedContentTokenCount;
          }
          if (typeof chunk.usageMetadata.thoughtsTokenCount === 'number') {
            reasoningTokens = chunk.usageMetadata.thoughtsTokenCount;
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
      getUsage: async () =>
        extractStandardUsage(
          modelDef.id,
          {
            promptTokens,
            completionTokens:
              completionTokens > 0
                ? completionTokens
                : Math.max(1, Math.ceil(emittedChars / 4)),
            cachedTokens,
            reasoningTokens,
          },
          { promptChars, completionChars: emittedChars }
        ),
    };
  },

  async complete(params: AdapterStreamParams): Promise<AdapterCompleteResult> {
    const handle = this.stream(params);
    let text = '';
    for await (const delta of handle.textStream) {
      text += delta;
    }
    const usage = await handle.getUsage();
    return { text, usage };
  },

  normalizeError(err: unknown, requestId?: string) {
    return normalizeProviderError(err, { provider: 'gemini', requestId });
  },

  extractUsage(modelId, raw, fallback) {
    return extractStandardUsage(modelId, raw, fallback);
  },
};
