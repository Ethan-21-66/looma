import type {
  AIProvider,
  AttachmentRef,
  CustomModelItem,
  LiveFetchedModel,
  ModelDefinition,
} from '@/types/ai';
import type { ThreadMode } from '@/types/database';

export const AUTO_ROUTE_MODEL_ID = 'auto';
export const DEFAULT_MODEL_ID = 'gemini-4-hydrogen';
export const DEFAULT_FAST_GEMINI_MODEL_ID = 'gemini-3.8-flash';
export const DEFAULT_ORCHESTRATOR_MODEL_ID = 'gemini-3.5-flash-lite';
export const RECOMMENDED_ORCHESTRATOR_MODEL_IDS = [
  'gemini-3.5-flash-lite',
  'gpt-6-luna',
  'claude-haiku-5-5',
] as const;

export const DEFAULT_COMPARE_MODELS: [string, string] = [
  'gemini-4-hydrogen',
  'claude-sonnet-5-5',
];

const RETIRED_MODEL_REMAPS: Record<string, string> = {
  'auto-route': AUTO_ROUTE_MODEL_ID,
  'gemini-4-argon': DEFAULT_MODEL_ID,
  'gemini-2.5-pro': DEFAULT_MODEL_ID,
  'gemini-2.5-flash': DEFAULT_MODEL_ID,
  'gemini-2.5-flash-lite': DEFAULT_MODEL_ID,
  'gemini-2.0-flash': DEFAULT_MODEL_ID,
  'gemini-2.0-flash-001': DEFAULT_MODEL_ID,
  'gemini-2.0-flash-lite': DEFAULT_MODEL_ID,
  'gemini-1.5-pro': DEFAULT_MODEL_ID,
  'gemini-1.5-flash': DEFAULT_MODEL_ID,
  'gemini-1.5-flash-latest': DEFAULT_MODEL_ID,
  'gemini-pro': DEFAULT_MODEL_ID,
  'gemini-1.0-pro': DEFAULT_MODEL_ID,
  'claude-sonnet-4': DEFAULT_MODEL_ID,
  'claude-sonnet-4-5': DEFAULT_MODEL_ID,
  'claude-3-5-haiku-latest': DEFAULT_MODEL_ID,
  'gpt-4o': DEFAULT_MODEL_ID,
  'gpt-4o-mini': DEFAULT_MODEL_ID,
};

export function isRetiredModelId(id?: string | null): boolean {
  if (!id) return false;
  const trimmed = id.trim();
  const baseId = trimmed.includes('/')
    ? trimmed.slice(trimmed.indexOf('/') + 1)
    : trimmed;
  if (
    trimmed !== 'auto-route' &&
    (Object.prototype.hasOwnProperty.call(RETIRED_MODEL_REMAPS, trimmed) ||
      Object.prototype.hasOwnProperty.call(RETIRED_MODEL_REMAPS, baseId))
  ) {
    return true;
  }
  return /^(gpt-4o(?:$|[-.])|claude-sonnet-4(?:$|[-.])|gemini-(?:2\.5|2\.0|1\.5|1\.0)-|gemini-4-argon)/i.test(
    baseId
  );
}

/**
 * Maps retired legacy model IDs (or 'auto-route' aliases) to active current model IDs.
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
    inputCostPer1M: 0.4,
    outputCostPer1M: 2.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat'],
    badge: 'Smart',
    description:
      'Uses the Orchestration Layer Model to route every prompt to the ideal model.',
    isAutoRoute: true,
  },
  // Google Gemini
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
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Default',
    description:
      'Fast default everyday coding, tool calling, and multimodal model.',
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
    supportsTools: true,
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
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Research',
    description:
      'Deep frontier reasoning, verification, and rigorous research synthesis.',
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
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Agentic',
    description: 'Fast agentic workhorse with 1M context and strong code velocity.',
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
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Orchestrator',
    description:
      'Ultra-fast, lowest-cost routing, handoff, titling, and orchestration.',
  },
  // OpenAI
  {
    id: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    provider: 'openai',
    iconPath: '/icons/openai.svg',
    contextWindow: 400_000,
    inputCostPer1M: 1.75,
    outputCostPer1M: 7.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Coding',
    description:
      'Everyday OpenAI engineering, multi-step agents, and structured tool use.',
  },
  {
    id: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    provider: 'openai',
    iconPath: '/icons/openai.svg',
    contextWindow: 400_000,
    inputCostPer1M: 3.5,
    outputCostPer1M: 14.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Frontier',
    description:
      'Frontier analytical reasoning, system design, and deep problem solving.',
  },
  {
    id: 'gpt-6.1-terra',
    name: 'GPT-6.1 Terra',
    provider: 'openai',
    iconPath: '/icons/openai.svg',
    contextWindow: 256_000,
    inputCostPer1M: 0.8,
    outputCostPer1M: 3.2,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Visual',
    description:
      'Fast visual analysis, clear prose, and balanced multimodal drafts.',
  },
  {
    id: 'gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'openai',
    iconPath: '/icons/openai.svg',
    contextWindow: 128_000,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Fast',
    description:
      'Ultra-fast classification, routing, and structured orchestration turns.',
  },
  // Anthropic Claude 5.5 Family (official SDK slugs)
  {
    id: 'claude-sonnet-5-5',
    name: 'Claude Sonnet 5.5',
    provider: 'anthropic',
    iconPath: '/icons/anthropic.svg',
    contextWindow: 200_000,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Coding',
    description:
      'Precision software architecture, prose craft, and Living Canvas editing.',
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    provider: 'anthropic',
    iconPath: '/icons/anthropic.svg',
    contextWindow: 200_000,
    inputCostPer1M: 10.0,
    outputCostPer1M: 30.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Frontier',
    description:
      'Deepest Anthropic reasoning for complex audits, research, and refactors.',
  },
  {
    id: 'claude-haiku-5-5',
    name: 'Claude Haiku 5.5',
    provider: 'anthropic',
    iconPath: '/icons/anthropic.svg',
    contextWindow: 200_000,
    inputCostPer1M: 0.8,
    outputCostPer1M: 4.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Fast',
    description:
      'Near-instant Anthropic coding helper, routing classifier, and summarizer.',
  },
  // OpenRouter & Open Weights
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
    supportsTools: false,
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
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Meta',
    description: 'Fast open-weights general assistant from Meta via OpenRouter.',
  },
  {
    id: 'mistralai/mistral-large',
    name: 'Mistral Large',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 128_000,
    inputCostPer1M: 2.0,
    outputCostPer1M: 6.0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Mistral',
    description: 'High-precision multilingual reasoning and code from Mistral via OpenRouter.',
  },
  // Kling Studio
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
    'claude-sonnet-5-5',
    'gpt-6.2-sol',
  ],
  'gemini-4-neon': [
    'gemini-4-hydrogen',
    'gemini-4-carbon',
    'gemini-3.8-flash',
    'claude-sonnet-5-5',
    'gpt-6.2-astra',
  ],
  'gemini-4-carbon': [
    'gemini-4-neon',
    'gemini-4-hydrogen',
    'claude-opus-5-5',
    'gpt-6.2-astra',
  ],
  'gemini-3.8-flash': [
    'gemini-4-hydrogen',
    'gemini-3.5-flash-lite',
    'gemini-4-neon',
    'gpt-6-luna',
    'claude-haiku-5-5',
  ],
  'gemini-3.5-flash-lite': [
    'gemini-3.8-flash',
    'gemini-4-hydrogen',
    'gpt-6-luna',
    'claude-haiku-5-5',
  ],
  'gpt-6.2-sol': [
    'gpt-6.1-terra',
    'gpt-6.2-astra',
    'gemini-4-hydrogen',
    'claude-sonnet-5-5',
  ],
  'gpt-6.2-astra': [
    'gpt-6.2-sol',
    'gemini-4-carbon',
    'claude-opus-5-5',
    'gemini-4-neon',
  ],
  'gpt-6.1-terra': [
    'gpt-6.2-sol',
    'gpt-6-luna',
    'gemini-4-hydrogen',
    'claude-sonnet-5-5',
  ],
  'gpt-6-luna': [
    'gpt-6.1-terra',
    'gpt-6.2-sol',
    'gemini-3.5-flash-lite',
    'claude-haiku-5-5',
  ],
  'claude-sonnet-5-5': [
    'claude-opus-5-5',
    'claude-haiku-5-5',
    'gemini-4-neon',
    'gpt-6.2-sol',
  ],
  'claude-opus-5-5': [
    'claude-sonnet-5-5',
    'gemini-4-carbon',
    'gpt-6.2-astra',
  ],
  'claude-haiku-5-5': [
    'claude-sonnet-5-5',
    'gemini-3.8-flash',
    'gpt-6-luna',
  ],
  'deepseek/deepseek-r1': [
    'meta-llama/llama-3.3-70b-instruct',
    'gemini-4-carbon',
    'gemini-4-neon',
    'claude-sonnet-5-5',
  ],
  'meta-llama/llama-3.3-70b-instruct': [
    'deepseek/deepseek-r1',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
    'gpt-6-luna',
  ],
  'mistralai/mistral-large': [
    'meta-llama/llama-3.3-70b-instruct',
    'gemini-4-hydrogen',
    'claude-sonnet-5-5',
  ],
  'kling-v1.6': [],
};

export type ProviderFilterKey =
  | 'all'
  | 'google'
  | 'openai'
  | 'anthropic'
  | 'meta'
  | 'mistral'
  | 'openrouter'
  | 'local';

export const PROVIDER_FILTER_CHIPS: Array<{
  key: ProviderFilterKey;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'google', label: 'Google' },
  { key: 'openai', label: 'OpenAI' },
  { key: 'anthropic', label: 'Anthropic' },
  { key: 'meta', label: 'Meta' },
  { key: 'mistral', label: 'Mistral' },
  { key: 'openrouter', label: 'OpenRouter' },
  { key: 'local', label: 'Local' },
];

export function matchesProviderFilter(
  model: ModelDefinition,
  filter: ProviderFilterKey
): boolean {
  if (filter === 'all') return true;
  const hay = `${model.id} ${model.name} ${model.provider} ${model.customProviderName ?? ''}`.toLowerCase();
  switch (filter) {
    case 'google':
      return model.provider === 'gemini';
    case 'openai':
      return model.provider === 'openai';
    case 'anthropic':
      return model.provider === 'anthropic';
    case 'meta':
      return hay.includes('llama') || hay.includes('meta-llama');
    case 'mistral':
      return hay.includes('mistral') || hay.includes('codestral') || hay.includes('devstral');
    case 'openrouter':
      return model.provider === 'openrouter';
    case 'local':
      return (
        model.provider === 'custom' ||
        hay.includes('ollama') ||
        hay.includes('lm studio') ||
        hay.includes('localhost')
      );
    default:
      return true;
  }
}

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

export function liveModelToDefinition(live: LiveFetchedModel): ModelDefinition {
  const iconPathByProvider: Record<LiveFetchedModel['provider'], string> = {
    gemini: '/icons/gemini.svg',
    openai: '/icons/openai.svg',
    anthropic: '/icons/anthropic.svg',
    openrouter: '/icons/openrouter.svg',
  };
  return {
    id: live.id,
    name: live.name,
    provider: live.provider,
    iconPath: iconPathByProvider[live.provider],
    contextWindow: live.contextWindow || 128_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: live.provider !== 'openrouter',
    supportsStreaming: true,
    modes: ['chat', 'compare'],
    badge: 'Live',
    description: `Live discovered ${live.provider} endpoint (${live.id}).`,
  };
}

export function getModelById(
  modelId: string,
  customModels: CustomModelItem[] = [],
  liveModels: LiveFetchedModel[] = []
): ModelDefinition | undefined {
  const builtin = MODEL_CATALOG.find((model) => model.id === modelId);
  if (builtin) return builtin;

  const custom = customModels.find(
    (item) => item.id === modelId || item.modelSlug === modelId
  );
  if (custom) return customModelToDefinition(custom);

  const live = liveModels.find((item) => item.id === modelId);
  return live ? liveModelToDefinition(live) : undefined;
}

export function getModelsByMode(
  mode: ThreadMode,
  customModels: CustomModelItem[] = [],
  liveModels: LiveFetchedModel[] = []
): ModelDefinition[] {
  const builtin = MODEL_CATALOG.filter(
    (model) =>
      model.modes.includes(mode) && !(mode === 'compare' && model.isAutoRoute)
  );
  if (mode === 'studio') return builtin;

  const seen = new Set(builtin.map((m) => m.id));
  const mergedLive = liveModels
    .filter((lm) => !seen.has(lm.id) && !isRetiredModelId(lm.id))
    .map((lm) => {
      seen.add(lm.id);
      return liveModelToDefinition(lm);
    });

  return [
    ...builtin,
    ...mergedLive,
    ...customModels.map(customModelToDefinition),
  ];
}

export function getFallbackChain(modelId: string): ModelDefinition[] {
  const resolvedId = normalizeModelId(modelId);
  const fallbackIds = MODEL_FALLBACK_CHAINS[resolvedId] ?? [
    DEFAULT_MODEL_ID,
    DEFAULT_FAST_GEMINI_MODEL_ID,
    'gemini-4-neon',
    'gemini-3.5-flash-lite',
    'claude-sonnet-5-5',
    'gpt-6.2-sol',
  ];
  return fallbackIds
    .map((id) => getModelById(id))
    .filter((model): model is ModelDefinition =>
      Boolean(model && !model.isAutoRoute)
    );
}

export type SmartRouteIntent =
  | 'vision_multimodal'
  | 'long_doc'
  | 'web_search'
  | 'deep_coding'
  | 'research_proof'
  | 'quick_qa'
  | 'general';

export type RoutingPolicy =
  | 'best_quality'
  | 'fastest'
  | 'cheapest'
  | 'privacy_first';

export function getRelativePriceTier(
  model: ModelDefinition
): '$' | '$$' | '$$$' | 'Free' {
  if (model.provider === 'custom') return 'Free';
  if (model.isAutoRoute) return '$';
  const blended = model.inputCostPer1M + model.outputCostPer1M;
  if (blended <= 0) return 'Free';
  if (blended <= 2.5) return '$';
  if (blended <= 12) return '$$';
  return '$$$';
}

export function selectModelForIntent(params: {
  intent: SmartRouteIntent;
  routingPolicy?: RoutingPolicy;
  availableProviders?: Set<AIProvider>;
  customModels?: CustomModelItem[];
}): { modelId: string; reason: string } {
  const available = params.availableProviders;
  const policy = params.routingPolicy ?? 'best_quality';

  const pickAvailable = (
    preferredOrder: string[],
    fallbackId: string
  ): string => {
    if (policy === 'privacy_first' && params.customModels && params.customModels.length > 0) {
      const enabledCustom = params.customModels.find((item) => item.isEnabled);
      if (enabledCustom) return enabledCustom.id;
    }
    if (!available || available.size === 0) return preferredOrder[0] ?? fallbackId;
    for (const candidateId of preferredOrder) {
      const def = getModelById(candidateId, params.customModels);
      if (def && available.has(def.provider)) {
        return def.id;
      }
    }
    return fallbackId;
  };

  if (policy === 'fastest') {
    const fastestByIntent: Record<SmartRouteIntent, string[]> = {
      vision_multimodal: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gpt-6-luna'],
      long_doc: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
      web_search: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gpt-6-luna'],
      deep_coding: ['gemini-3.8-flash', 'gemini-4-hydrogen', 'claude-haiku-5-5'],
      research_proof: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gpt-6-luna'],
      quick_qa: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-6-luna'],
      general: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-6-luna'],
    };
    return {
      modelId: pickAvailable(fastestByIntent[params.intent], 'gemini-3.8-flash'),
      reason: 'Fastest latency policy',
    };
  }

  if (policy === 'cheapest') {
    const cheapestByIntent: Record<SmartRouteIntent, string[]> = {
      vision_multimodal: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-6-luna'],
      long_doc: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'],
      web_search: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-6-luna'],
      deep_coding: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'deepseek/deepseek-r1'],
      research_proof: ['deepseek/deepseek-r1', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
      quick_qa: ['gemini-3.5-flash-lite', 'gpt-6-luna', 'claude-haiku-5-5'],
      general: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-6-luna'],
    };
    return {
      modelId: pickAvailable(cheapestByIntent[params.intent], 'gemini-3.5-flash-lite'),
      reason: 'Cheapest token-cost policy',
    };
  }

  if (policy === 'privacy_first') {
    const privacyOrder =
      params.intent === 'deep_coding' || params.intent === 'research_proof'
        ? ['claude-sonnet-5-5', 'claude-opus-5-5', 'gemini-4-neon']
        : ['claude-haiku-5-5', 'claude-sonnet-5-5', 'gemini-3.8-flash'];
    const hasCustom = Boolean(params.customModels?.some((item) => item.isEnabled));
    return {
      modelId: pickAvailable(privacyOrder, 'claude-sonnet-5-5'),
      reason: hasCustom
        ? 'Privacy-first local/custom endpoint'
        : 'Privacy-first zero-training API tier',
    };
  }

  switch (params.intent) {
    case 'vision_multimodal':
      return {
        modelId: pickAvailable(
          ['gemini-4-hydrogen', 'gpt-6.1-terra', 'claude-sonnet-5-5', 'gemini-4-neon'],
          'gemini-4-hydrogen'
        ),
        reason: 'Multimodal vision analysis',
      };
    case 'long_doc':
      return {
        modelId: pickAvailable(
          ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-4-neon', 'claude-sonnet-5-5'],
          'gemini-4-hydrogen'
        ),
        reason: '1M-context long document synthesis',
      };
    case 'web_search':
      return {
        modelId: pickAvailable(
          ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gpt-6.1-terra', 'claude-sonnet-5-5'],
          'gemini-4-hydrogen'
        ),
        reason: 'Web-grounded synthesis & citations',
      };
    case 'deep_coding':
      return {
        modelId: pickAvailable(
          ['gemini-4-neon', 'claude-sonnet-5-5', 'gpt-6.2-sol', 'gemini-4-hydrogen'],
          'gemini-4-neon'
        ),
        reason: 'Complex engineering & debugging',
      };
    case 'research_proof':
      return {
        modelId: pickAvailable(
          ['gemini-4-carbon', 'claude-opus-5-5', 'gpt-6.2-astra', 'deepseek/deepseek-r1'],
          'gemini-4-carbon'
        ),
        reason: 'Deep reasoning & verification',
      };
    case 'quick_qa':
      return {
        modelId: pickAvailable(
          ['gemini-3.5-flash-lite', 'gpt-6-luna', 'claude-haiku-5-5', 'gemini-3.8-flash'],
          'gemini-3.5-flash-lite'
        ),
        reason: 'Fast lightweight Q&A',
      };
    default:
      return {
        modelId: pickAvailable(
          ['gemini-4-hydrogen', 'gpt-6.1-terra', 'claude-sonnet-5-5', 'gemini-3.8-flash'],
          'gemini-4-hydrogen'
        ),
        reason: 'Balanced everyday reasoning',
      };
  }
}

export function selectSmartRouteModel(params: {
  promptText: string;
  attachments?: AttachmentRef[];
  tavilyEnabled?: boolean;
  routingPolicy?: RoutingPolicy;
  availableProviders?: Set<AIProvider>;
  customModels?: CustomModelItem[];
}): { modelId: string; reason: string; intent: SmartRouteIntent } {
  const trimmed = params.promptText.trim();
  const lower = trimmed.toLowerCase();
  const attachments = params.attachments ?? [];
  const hasImages = attachments.some((att) => att.type.startsWith('image/'));
  const hasLongDoc =
    trimmed.length > 4000 ||
    attachments.some(
      (att) =>
        att.kind === 'document' &&
        ((att.chunkCount ?? 0) >= 6 || att.size >= 80_000)
    );
  const isWebSearch =
    Boolean(params.tavilyEnabled) || lower.startsWith('/search');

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
    trimmed.length < 120 &&
    !hasImages &&
    !hasLongDoc &&
    !isWebSearch &&
    !isComplexCodingOrDesign &&
    !isDeepResearchOrProof;

  const intent: SmartRouteIntent = hasImages
    ? 'vision_multimodal'
    : hasLongDoc
      ? 'long_doc'
      : isWebSearch
        ? 'web_search'
        : isComplexCodingOrDesign
          ? 'deep_coding'
          : isDeepResearchOrProof
            ? 'research_proof'
            : isShortSimplePrompt
              ? 'quick_qa'
              : 'general';

  const picked = selectModelForIntent({
    intent,
    routingPolicy: params.routingPolicy,
    availableProviders: params.availableProviders,
    customModels: params.customModels,
  });

  return { ...picked, intent };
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
