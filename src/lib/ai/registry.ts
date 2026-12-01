import type {
  AIProvider,
  AttachmentRef,
  CustomModelItem,
  ModelDefinition,
} from '@/types/ai';
import type { ThreadMode } from '@/types/database';

export const AUTO_ROUTE_MODEL_ID = 'auto';
export const DEFAULT_MODEL_ID = 'gemini-4-hydrogen';
export const DEFAULT_FAST_GEMINI_MODEL_ID = 'gemini-3.8-flash';
export const DEFAULT_COMPARE_MODELS: [string, string] = [
  'gemini-4-hydrogen',
  'claude-sonnet-4',
];

const RETIRED_MODEL_REMAPS: Record<string, string> = {
  'auto-route': AUTO_ROUTE_MODEL_ID,
  'gemini-2.5-pro': 'gemini-4-hydrogen',
  'gemini-2.5-flash': 'gemini-3.8-flash',
  'gemini-2.5-flash-lite': 'gemini-3.5-flash-lite',
  'gemini-2.0-flash': 'gemini-3.8-flash',
  'gemini-2.0-flash-001': 'gemini-3.8-flash',
  'gemini-1.5-pro': 'gemini-4-hydrogen',
  'gemini-1.5-flash': 'gemini-3.8-flash',
  'gemini-1.5-flash-latest': 'gemini-3.8-flash',
};

export function isRetiredModelId(id?: string | null): boolean {
  if (!id) return false;
  const normalized = id.trim();
  return (
    normalized !== 'auto-route' &&
    Object.prototype.hasOwnProperty.call(RETIRED_MODEL_REMAPS, normalized)
  );
}

/**
 * Maps retired legacy Gemini IDs (or 'auto-route' aliases) to active current model IDs.
 */
export function normalizeModelId(id?: string | null): string {
  if (!id || !id.trim()) return DEFAULT_MODEL_ID;
  const trimmed = id.trim();
  return RETIRED_MODEL_REMAPS[trimmed] ?? trimmed;
}

export const resolveActiveModelId = normalizeModelId;

export const MODEL_CATALOG: ModelDefinition[] = [
  {
    id: AUTO_ROUTE_MODEL_ID,
    name: 'Auto-Route (Smart)',
    provider: 'gemini',
    iconPath: '/icons/looma.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.5,
    outputCostPer1M: 3.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat'],
    badge: 'Smart',
    description:
      'Automatically picks the fastest or deepest configured model per prompt.',
    isAutoRoute: true,
  },
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.4,
    outputCostPer1M: 2.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Default',
    description:
      'Fast, default everyday coding, tool calling, and multimodal model.',
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 1.0,
    outputCostPer1M: 6.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Engineering',
    description:
      'Complex software engineering, debugging, and deep architecture reasoning.',
  },
  {
    id: 'gemini-4-carbon',
    name: 'Gemini 4 Carbon',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 1.5,
    outputCostPer1M: 10.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Research',
    description:
      'Deep verification, rigorous research, and hard analytical reasoning.',
  },
  {
    id: 'gemini-4-argon',
    name: 'Gemini 4 Argon',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 1.25,
    outputCostPer1M: 7.5,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Frontier',
    description:
      'Frontier reasoning optimized for concise, lean high-precision turns.',
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Agentic',
    description: 'High-speed agentic & coding workhorse with 1M context.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.08,
    outputCostPer1M: 0.3,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Lite',
    description: 'Ultra-fast, lowest-cost general multimodal model.',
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
    id: 'claude-3-5-haiku-latest',
    name: 'Claude 3.5 Haiku',
    provider: 'anthropic',
    iconPath: '/icons/anthropic.svg',
    contextWindow: 200_000,
    inputCostPer1M: 0.8,
    outputCostPer1M: 4.0,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Fast',
    description: 'High-throughput coding assistance and quick summaries.',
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
    id: 'gpt-4o-mini',
    name: 'GPT-4o Mini',
    provider: 'openai',
    iconPath: '/icons/openai.svg',
    contextWindow: 128_000,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    supportsVision: true,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Fast',
    description: 'Cost-efficient multimodal chat and structured extraction.',
  },
  {
    id: 'deepseek/deepseek-r1',
    name: 'DeepSeek R1',
    provider: 'openrouter',
    iconPath: '/icons/deepseek.svg',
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
    id: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 128_000,
    inputCostPer1M: 0.12,
    outputCostPer1M: 0.3,
    supportsVision: false,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Open',
    description: 'Fast open-weights general assistant via OpenRouter.',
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
  'gemini-4-hydrogen': [
    'gemini-3.8-flash',
    'gemini-4-neon',
    'gemini-3.5-flash-lite',
    'claude-sonnet-4',
    'gpt-4o',
  ],
  'gemini-4-neon': [
    'gemini-4-hydrogen',
    'gemini-4-carbon',
    'gemini-3.8-flash',
    'claude-sonnet-4',
  ],
  'gemini-4-carbon': [
    'gemini-4-argon',
    'gemini-4-neon',
    'gemini-4-hydrogen',
    'claude-sonnet-4',
  ],
  'gemini-4-argon': [
    'gemini-4-carbon',
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gpt-4o',
  ],
  'gemini-3.8-flash': [
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-4-neon',
    'gpt-4o-mini',
  ],
  'gemini-3.5-flash-lite': [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gpt-4o-mini',
  ],
  'claude-sonnet-4': ['gemini-4-neon', 'gemini-4-hydrogen', 'gpt-4o'],
  'claude-3-5-haiku-latest': [
    'gemini-3.8-flash',
    'claude-sonnet-4',
    'gpt-4o-mini',
  ],
  'gpt-4o': ['gemini-4-hydrogen', 'gemini-4-neon', 'claude-sonnet-4'],
  'gpt-4o-mini': ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-4o'],
  'deepseek/deepseek-r1': [
    'gemini-4-carbon',
    'gemini-4-neon',
    'claude-sonnet-4',
  ],
  'meta-llama/llama-3.3-70b-instruct': [
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gpt-4o-mini',
  ],
  'kling-v1.6': [],
};

export function customModelToDefinition(item: CustomModelItem): ModelDefinition {
  return {
    id: item.id,
    name: item.displayName,
    provider: 'custom',
    iconPath: '/icons/openrouter.svg',
    contextWindow: item.contextWindow || 128_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: item.supportsVision,
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: item.providerName,
    description: `Custom OpenAI-compatible model (${item.modelSlug}) via ${item.providerName}.`,
    customProviderId: item.providerId,
    customBaseUrl: item.baseUrl,
    customModelSlug: item.modelSlug,
    customProviderName: item.providerName,
  };
}

export function getModelById(
  modelId: string,
  customModels: CustomModelItem[] = []
): ModelDefinition | undefined {
  const builtin = MODEL_CATALOG.find((model) => model.id === modelId);
  if (builtin) return builtin;

  const custom = customModels.find(
    (item) => item.id === modelId || item.modelSlug === modelId
  );
  return custom ? customModelToDefinition(custom) : undefined;
}

export function getModelsByMode(
  mode: ThreadMode,
  customModels: CustomModelItem[] = []
): ModelDefinition[] {
  const builtin = MODEL_CATALOG.filter(
    (model) =>
      model.modes.includes(mode) && !(mode === 'compare' && model.isAutoRoute)
  );
  if (mode === 'studio') return builtin;
  return [...builtin, ...customModels.map(customModelToDefinition)];
}

export function getFallbackChain(modelId: string): ModelDefinition[] {
  const resolvedId = normalizeModelId(modelId);
  const fallbackIds = MODEL_FALLBACK_CHAINS[resolvedId] ?? [
    DEFAULT_MODEL_ID,
    DEFAULT_FAST_GEMINI_MODEL_ID,
    'gemini-4-neon',
    'gemini-3.5-flash-lite',
    'claude-sonnet-4',
    'gpt-4o',
  ];
  return fallbackIds
    .map((id) => getModelById(id))
    .filter((model): model is ModelDefinition =>
      Boolean(model && !model.isAutoRoute)
    );
}

export function selectSmartRouteModel(params: {
  promptText: string;
  attachments?: AttachmentRef[];
  availableProviders?: Set<AIProvider>;
}): { modelId: string; reason: string } {
  const trimmed = params.promptText.trim();
  const lower = trimmed.toLowerCase();
  const hasImages = (params.attachments ?? []).some((att) =>
    att.type.startsWith('image/')
  );
  const available = params.availableProviders;

  const isComplexCodingOrDesign =
    trimmed.length > 320 ||
    trimmed.includes('```') ||
    /\b(architect|architecture|refactor|debug|typescript|sql|algorithm|compare|design|system diagram|optimize)\b/.test(
      lower
    );

  const isDeepResearchOrProof =
    /\b(verify|verification|proof|math|theorem|research|deep dive|tradeoff|audit)\b/.test(
      lower
    );

  const isShortSimplePrompt =
    trimmed.length < 120 && !hasImages && !isComplexCodingOrDesign && !isDeepResearchOrProof;

  const pickAvailable = (
    preferredOrder: string[],
    fallbackId: string
  ): string => {
    if (!available || available.size === 0) return preferredOrder[0] ?? fallbackId;
    for (const candidateId of preferredOrder) {
      const def = getModelById(candidateId);
      if (def && available.has(def.provider)) {
        return def.id;
      }
    }
    return fallbackId;
  };

  if (hasImages) {
    return {
      modelId: pickAvailable(
        ['gemini-4-hydrogen', 'gemini-4-neon', 'gpt-4o', 'claude-sonnet-4'],
        'gemini-4-hydrogen'
      ),
      reason: 'Selected Gemini 4 Hydrogen for multimodal image understanding.',
    };
  }

  if (isComplexCodingOrDesign) {
    return {
      modelId: pickAvailable(
        ['gemini-4-neon', 'claude-sonnet-4', 'gemini-4-hydrogen', 'gpt-4o'],
        'gemini-4-neon'
      ),
      reason: 'Selected Gemini 4 Neon for complex code and system design.',
    };
  }

  if (isDeepResearchOrProof) {
    return {
      modelId: pickAvailable(
        ['gemini-4-carbon', 'gemini-4-argon', 'deepseek/deepseek-r1', 'claude-sonnet-4'],
        'gemini-4-carbon'
      ),
      reason: 'Selected Gemini 4 Carbon for deep verification and research.',
    };
  }

  if (isShortSimplePrompt) {
    return {
      modelId: pickAvailable(
        ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-4o-mini', 'claude-3-5-haiku-latest'],
        'gemini-3.5-flash-lite'
      ),
      reason: 'Selected Gemini 3.5 Flash-Lite for ultra-fast response.',
    };
  }

  return {
    modelId: pickAvailable(
      ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gpt-4o-mini', 'claude-sonnet-4'],
      'gemini-4-hydrogen'
    ),
    reason: 'Selected Gemini 4 Hydrogen for balanced everyday tasks.',
  };
}

export function estimateCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number
): number {
  const model = getModelById(normalizeModelId(modelId));
  if (!model) return 0;
  const inputCost = (promptTokens / 1_000_000) * model.inputCostPer1M;
  const outputCost = (completionTokens / 1_000_000) * model.outputCostPer1M;
  return Number((inputCost + outputCost).toFixed(6));
}
