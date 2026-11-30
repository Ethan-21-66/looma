import type { ModelDefinition } from '@/types/ai';
import type { ThreadMode } from '@/types/database';

export const DEFAULT_MODEL_ID = 'gemini-2.5-pro';
export const DEFAULT_COMPARE_MODELS: [string, string] = [
  'gemini-2.5-pro',
  'claude-sonnet-4',
];

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 1.25,
    outputCostPer1M: 10.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Flagship',
    description: 'Deep reasoning, 1M context window, multimodal analysis.',
  },
  {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Fast',
    description: 'Low-latency multimodal chat and rapid synthesis.',
  },
  {
    id: 'claude-sonnet-4',
    name: 'Claude Sonnet 4',
    provider: 'anthropic',
    iconPath: '/icons/anthropic.svg',
    contextWindow: 200_000,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Coding',
    description: 'Precision software architecture, prose, and artifact editing.',
  },
  {
    id: 'gpt-4o',
    name: 'GPT-4o',
    provider: 'openai',
    iconPath: '/icons/openai.svg',
    contextWindow: 128_000,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    description: 'Balanced omni-modal reasoning and tool use.',
  },
  {
    id: 'deepseek/deepseek-r1',
    name: 'DeepSeek R1',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 128_000,
    inputCostPer1M: 0.55,
    outputCostPer1M: 2.19,
    supportsVision: false,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Reasoning',
    description: 'Open-weights step-by-step reasoning via OpenRouter.',
  },
  {
    id: 'kling-v1.6',
    name: 'Kling v1.6 Studio',
    provider: 'kling',
    iconPath: '/icons/kling.svg',
    contextWindow: 4_096,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: true,
    supportsStreaming: false,
    modes: ['studio'],
    badge: 'Media',
    description: 'High-fidelity image and cinematic video generation.',
  },
];

export const MODEL_FALLBACK_CHAINS: Record<string, string[]> = {
  'gemini-2.5-pro': ['gemini-2.5-flash', 'claude-sonnet-4', 'gpt-4o'],
  'gemini-2.5-flash': ['gemini-2.5-pro', 'gpt-4o'],
  'claude-sonnet-4': ['gemini-2.5-pro', 'gpt-4o'],
  'gpt-4o': ['gemini-2.5-pro', 'claude-sonnet-4'],
  'deepseek/deepseek-r1': ['gemini-2.5-pro', 'gemini-2.5-flash'],
  'kling-v1.6': [],
};

export function getModelById(modelId: string): ModelDefinition | undefined {
  return MODEL_CATALOG.find((model) => model.id === modelId);
}

export function getModelsByMode(mode: ThreadMode): ModelDefinition[] {
  return MODEL_CATALOG.filter((model) => model.modes.includes(mode));
}

export function getFallbackChain(modelId: string): ModelDefinition[] {
  const fallbackIds = MODEL_FALLBACK_CHAINS[modelId] ?? [DEFAULT_MODEL_ID];
  return fallbackIds
    .map((id) => getModelById(id))
    .filter((model): model is ModelDefinition => Boolean(model));
}

export function estimateCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number
): number {
  const model = getModelById(modelId);
  if (!model) return 0;
  const inputCost = (promptTokens / 1_000_000) * model.inputCostPer1M;
  const outputCost = (completionTokens / 1_000_000) * model.outputCostPer1M;
  return Number((inputCost + outputCost).toFixed(6));
}
