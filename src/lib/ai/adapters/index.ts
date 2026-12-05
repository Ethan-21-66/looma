import type { AIProvider } from '@/types/ai';
import { anthropicAdapter } from './anthropic';
import { cohereAdapter } from './cohere';
import { customAdapter } from './custom';
import { geminiAdapter } from './gemini';
import { groqAdapter } from './groq';
import { mistralAdapter } from './mistral';
import { openaiAdapter } from './openai';
import { openrouterAdapter } from './openrouter';
import type { ProviderAdapter } from './types';

export * from './types';
export { ANTHROPIC_API_VERSION } from './anthropic';
export {
  clampGroqTemperature,
  createGroqSanitizingFetch,
  createOpenAICompatibleProviderClient,
  OPENAI_COMPATIBLE_BASE_URLS,
  sanitizeGroqRequestPayload,
} from './openai-compatible-factory';
export {
  anthropicAdapter,
  cohereAdapter,
  customAdapter,
  geminiAdapter,
  groqAdapter,
  mistralAdapter,
  openaiAdapter,
  openrouterAdapter,
};

const ADAPTERS: Record<Exclude<AIProvider, 'kling'>, ProviderAdapter> = {
  gemini: geminiAdapter,
  openai: openaiAdapter,
  anthropic: anthropicAdapter,
  openrouter: openrouterAdapter,
  groq: groqAdapter,
  mistral: mistralAdapter,
  cohere: cohereAdapter,
  custom: customAdapter,
};

export function getProviderAdapter(provider: AIProvider): ProviderAdapter {
  if (provider === 'kling') {
    throw new Error('Kling Media Studio uses startKlingGeneration/validateKlingCredentials directly.');
  }
  return ADAPTERS[provider];
}
