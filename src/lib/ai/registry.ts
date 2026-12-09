import type {
  AIProvider,
  AttachmentRef,
  CustomModelItem,
  LiveFetchedModel,
  ModelDefinition,
  ProviderAvailabilityStatus,
  ProviderStatusSummary,
} from '@/types/ai';
import type { ThreadMode } from '@/types/database';

export const AUTO_ROUTE_MODEL_ID = 'auto';
export const DEFAULT_MODEL_ID = 'gemini-4-hydrogen';
export const DEFAULT_FAST_GEMINI_MODEL_ID = 'gemini-3.5-flash';
export const DEFAULT_ORCHESTRATOR_MODEL_ID = 'gemini-3.5-flash-lite';
export const RECOMMENDED_ORCHESTRATOR_MODEL_IDS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
] as const;

export const DEFAULT_COMPARE_MODELS: [string, string] = [
  'gemini-4-hydrogen',
  'openai/gpt-oss-120b',
];

const RETIRED_MODEL_REMAPS: Record<string, string> = {
  'auto-route': AUTO_ROUTE_MODEL_ID,
  'gemini-4-argon': DEFAULT_MODEL_ID,
  'gemini-4-neon': DEFAULT_MODEL_ID,
  'gemini-4-carbon': DEFAULT_MODEL_ID,
  'gemini-3.8-flash': DEFAULT_FAST_GEMINI_MODEL_ID,
  'gemini-2.5-pro': DEFAULT_MODEL_ID,
  'gemini-2.5-flash': DEFAULT_FAST_GEMINI_MODEL_ID,
  'gemini-2.5-flash-lite': DEFAULT_ORCHESTRATOR_MODEL_ID,
  'gemini-2.0-flash': DEFAULT_FAST_GEMINI_MODEL_ID,
  'gemini-2.0-flash-001': DEFAULT_FAST_GEMINI_MODEL_ID,
  'gemini-2.0-flash-lite': DEFAULT_ORCHESTRATOR_MODEL_ID,
  'gemini-1.5-pro': DEFAULT_MODEL_ID,
  'gemini-1.5-flash': DEFAULT_FAST_GEMINI_MODEL_ID,
  'gemini-1.5-flash-latest': DEFAULT_FAST_GEMINI_MODEL_ID,
  'gemini-pro': DEFAULT_MODEL_ID,
  'gemini-1.0-pro': DEFAULT_MODEL_ID,
  'claude-sonnet-4': DEFAULT_MODEL_ID,
  'claude-sonnet-4-5': DEFAULT_MODEL_ID,
  'claude-3-5-haiku-latest': DEFAULT_ORCHESTRATOR_MODEL_ID,
  'gpt-4o': DEFAULT_MODEL_ID,
  'gpt-4o-mini': DEFAULT_ORCHESTRATOR_MODEL_ID,
  'codestral-latest': 'openai/gpt-oss-120b',
  'deepseek/deepseek-r1': 'deepseek/deepseek-v4-pro',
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
  if (trimmed.startsWith('openrouter/') && trimmed.indexOf('/', 11) > 11) {
    const stripped = trimmed.slice('openrouter/'.length);
    return RETIRED_MODEL_REMAPS[stripped] ?? stripped;
  }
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
  // Verified Working Google Gemini Models
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.4,
    outputCostPer1M: 2.0,
    pricingTiers: [
      { upToPromptTokens: 200_000, inputCostPer1M: 0.4, outputCostPer1M: 2.0, cachedInputMultiplier: 0.1 },
      { upToPromptTokens: Infinity, inputCostPer1M: 0.8, outputCostPer1M: 4.0, cachedInputMultiplier: 0.1 },
    ],
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Default',
    description:
      'Verified live default coding, tool calling, and 1M multimodal flagship.',
  },
  {
    id: 'gemini-3.5-flash',
    name: 'Gemini 3.5 Flash',
    provider: 'gemini',
    iconPath: '/icons/gemini.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Fast',
    description:
      'Verified low-latency 1M workhorse for fast coding, synthesis, and streaming.',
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
  // Verified Working Groq Models (LPU Inference)
  {
    id: 'openai/gpt-oss-120b',
    name: 'GPT-OSS 120B (Groq)',
    provider: 'groq',
    iconPath: '/icons/groq.svg',
    contextWindow: 131_072,
    inputCostPer1M: 0.33,
    outputCostPer1M: 0.71,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Fast LPU',
    description:
      'Verified live 120B reasoning & coding flagship on Groq ultra-fast LPU.',
  },
  {
    id: 'openai/gpt-oss-20b',
    name: 'GPT-OSS 20B (Groq)',
    provider: 'groq',
    iconPath: '/icons/groq.svg',
    contextWindow: 131_072,
    inputCostPer1M: 0.17,
    outputCostPer1M: 0.36,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: '20B LPU',
    description:
      'High-speed 20B Groq model for structured tool calls and rapid coding.',
  },
  {
    id: 'qwen/qwen3.8-27b',
    name: 'Qwen 3.8 27B (Groq)',
    provider: 'groq',
    iconPath: '/icons/groq.svg',
    contextWindow: 131_072,
    inputCostPer1M: 0.8,
    outputCostPer1M: 4.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Vision',
    description:
      'Multimodal Qwen 3.8 27B on Groq supporting text, vision, and tool calling.',
  },
  {
    id: 'allam-2-7b',
    name: 'ALLaM 2 7B (Groq)',
    provider: 'groq',
    iconPath: '/icons/groq.svg',
    contextWindow: 4_096,
    inputCostPer1M: 0.05,
    outputCostPer1M: 0.1,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: false,
    modes: ['chat', 'compare'],
    badge: 'Instant',
    description:
      'Sub-150ms lightweight Groq model for quick Q&A and instant replies.',
  },
  // Verified Working Cohere Models
  {
    id: 'command-a-03-2025',
    name: 'Command A (Cohere)',
    provider: 'cohere',
    iconPath: '/icons/cohere.svg',
    contextWindow: 256_000,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Enterprise',
    description:
      'Verified live Cohere flagship built for grounded RAG synthesis and tool use.',
  },
  {
    id: 'command-a-plus-05-2026',
    name: 'Command A+ (Cohere)',
    provider: 'cohere',
    iconPath: '/icons/cohere.svg',
    contextWindow: 256_000,
    inputCostPer1M: 3.0,
    outputCostPer1M: 12.0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Reasoning',
    description:
      'Next-gen Cohere Command A+ for complex analytical reasoning and synthesis.',
  },
  {
    id: 'command-a-vision-07-2025',
    name: 'Command A Vision (Cohere)',
    provider: 'cohere',
    iconPath: '/icons/cohere.svg',
    contextWindow: 128_000,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: false,
    modes: ['chat', 'compare'],
    badge: 'Vision',
    description:
      'Cohere multimodal vision-language model for charts, UI, and image analysis.',
  },
  {
    id: 'command-a-reasoning-08-2025',
    name: 'Command A Reasoning (Cohere)',
    provider: 'cohere',
    iconPath: '/icons/cohere.svg',
    contextWindow: 256_000,
    inputCostPer1M: 3.0,
    outputCostPer1M: 12.0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'Proof',
    description:
      'Dedicated multi-step reasoning model from Cohere for proofs and audits.',
  },
  {
    id: 'command-r-plus-08-2024',
    name: 'Command R+ (Cohere)',
    provider: 'cohere',
    iconPath: '/icons/cohere.svg',
    contextWindow: 128_000,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: true,
    modes: ['chat', 'compare'],
    badge: 'RAG',
    description:
      'Proven Cohere Command R+ for retrieval synthesis and structured outputs.',
  },
  // Verified Working OpenRouter Free Models
  {
    id: 'openrouter/free',
    name: 'OpenRouter Free Router',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 200_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: false,
    modes: ['chat', 'compare'],
    badge: 'Free Router',
    description:
      'Zero-cost OpenRouter auto-selector routing across live :free community models.',
  },
  {
    id: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    name: 'Nemotron 3 Ultra 550B (Free)',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: false,
    modes: ['chat', 'compare'],
    badge: '550B Free',
    description:
      '1M-context NVIDIA Nemotron 3 Ultra 550B MoE served free via OpenRouter.',
  },
  {
    id: 'nvidia/nemotron-3.5-super-vl:free',
    name: 'Nemotron 3.5 Super VL (Free)',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: true,
    supportsStreaming: true,
    supportsTools: false,
    modes: ['chat', 'compare'],
    badge: 'VL Free',
    description:
      '1M-context multimodal vision-language Nemotron 3.5 model served free via OpenRouter.',
  },
  {
    id: 'nvidia/nemotron-3.5-lightning:free',
    name: 'Nemotron 3.5 Lightning (Free)',
    provider: 'openrouter',
    iconPath: '/icons/openrouter.svg',
    contextWindow: 1_000_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision: false,
    supportsStreaming: true,
    supportsTools: false,
    modes: ['chat', 'compare'],
    badge: 'Fast Free',
    description:
      'Ultra-fast zero-cost 1M NVIDIA Nemotron 3.5 Lightning via OpenRouter.',
  },
  // Kling Studio (gated behind Kling Bearer or AccessKey+SecretKey credentials)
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
    supportsTools: false,
    modes: ['studio'],
    badge: 'Media',
    description: 'High-fidelity image and cinematic video generation.',
  },
];

export const MODEL_FALLBACK_CHAINS: Record<string, string[]> = {
  'gemini-4-hydrogen': [
    'openai/gpt-oss-120b',
    'gemini-3.5-flash',
    'command-a-03-2025',
    'nvidia/nemotron-3.5-lightning:free',
  ],
  'gemini-3.5-flash': [
    'openai/gpt-oss-20b',
    'gemini-3.5-flash-lite',
    'gemini-4-hydrogen',
    'nvidia/nemotron-3.5-lightning:free',
  ],
  'gemini-3.5-flash-lite': [
    'allam-2-7b',
    'gemini-3.5-flash',
    'nvidia/nemotron-3.5-lightning:free',
    'gemini-4-hydrogen',
  ],
  'openai/gpt-oss-120b': [
    'gemini-4-hydrogen',
    'command-a-03-2025',
    'openai/gpt-oss-20b',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
  ],
  'openai/gpt-oss-20b': [
    'gemini-3.5-flash',
    'openai/gpt-oss-120b',
    'nvidia/nemotron-3.5-lightning:free',
    'command-r-plus-08-2024',
  ],
  'qwen/qwen3.8-27b': [
    'gemini-4-hydrogen',
    'command-a-vision-07-2025',
    'nvidia/nemotron-3.5-super-vl:free',
  ],
  'allam-2-7b': [
    'gemini-3.5-flash-lite',
    'openai/gpt-oss-20b',
    'nvidia/nemotron-3.5-lightning:free',
  ],
  'command-a-03-2025': [
    'gemini-4-hydrogen',
    'openai/gpt-oss-120b',
    'command-r-plus-08-2024',
    'nvidia/nemotron-3.5-lightning:free',
  ],
  'command-a-plus-05-2026': [
    'command-a-reasoning-08-2025',
    'gemini-4-hydrogen',
    'openai/gpt-oss-120b',
  ],
  'command-a-vision-07-2025': [
    'gemini-4-hydrogen',
    'qwen/qwen3.8-27b',
    'nvidia/nemotron-3.5-super-vl:free',
  ],
  'command-a-reasoning-08-2025': [
    'command-a-plus-05-2026',
    'openai/gpt-oss-120b',
    'gemini-4-hydrogen',
    'nvidia/nemotron-3-ultra-550b-a55b:free',
  ],
  'command-r-plus-08-2024': [
    'command-a-03-2025',
    'gemini-3.5-flash',
    'openai/gpt-oss-20b',
  ],
  'openrouter/free': [
    'nvidia/nemotron-3.5-lightning:free',
    'openai/gpt-oss-20b',
    'gemini-3.5-flash',
  ],
  'nvidia/nemotron-3-ultra-550b-a55b:free': [
    'nvidia/nemotron-3.5-lightning:free',
    'openai/gpt-oss-120b',
    'gemini-4-hydrogen',
  ],
  'nvidia/nemotron-3.5-super-vl:free': [
    'gemini-4-hydrogen',
    'command-a-vision-07-2025',
    'qwen/qwen3.8-27b',
  ],
  'nvidia/nemotron-3.5-lightning:free': [
    'openai/gpt-oss-20b',
    'gemini-3.5-flash',
    'command-a-03-2025',
  ],
  'kling-v1.6': [],
};

export type ProviderFilterKey =
  | 'all'
  | 'google'
  | 'groq'
  | 'cohere'
  | 'openrouter'
  | 'mistral'
  | 'openai'
  | 'anthropic'
  | 'meta'
  | 'local';

export const PROVIDER_FILTER_CHIPS: Array<{
  key: ProviderFilterKey;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'google', label: 'Google' },
  { key: 'groq', label: 'Groq' },
  { key: 'cohere', label: 'Cohere' },
  { key: 'openrouter', label: 'OpenRouter' },
  { key: 'mistral', label: 'Mistral' },
  { key: 'openai', label: 'OpenAI' },
  { key: 'anthropic', label: 'Anthropic' },
  { key: 'meta', label: 'Meta' },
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
    case 'groq':
      return model.provider === 'groq';
    case 'cohere':
      return model.provider === 'cohere';
    case 'openai':
      return model.provider === 'openai';
    case 'anthropic':
      return model.provider === 'anthropic';
    case 'meta':
      return hay.includes('llama') || hay.includes('meta-llama');
    case 'mistral':
      return (
        model.provider === 'mistral' ||
        hay.includes('mistral') ||
        hay.includes('codestral') ||
        hay.includes('devstral')
      );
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

/** Returns true only when a model and endpoint safely support OpenAI-style tool calling. */
export function modelSupportsTools(
  model: Pick<ModelDefinition, 'id' | 'provider' | 'supportsTools'>
): boolean {
  if (!model.supportsTools) return false;
  if (model.provider === 'kling') return false;
  if (
    model.id === 'openrouter/free' ||
    (model.provider === 'openrouter' && model.id.endsWith(':free'))
  ) {
    return false;
  }
  return true;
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
    supportsTools: Boolean(item.supportsTools),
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
    groq: '/icons/groq.svg',
    mistral: '/icons/mistral.svg',
    cohere: '/icons/cohere.svg',
  };
  const supportsVision =
    live.provider === 'gemini' ||
    live.provider === 'openai' ||
    live.provider === 'anthropic' ||
    /vision|-vl\b|qwen3\.8|pixtral/i.test(live.id);
  const supportsTools =
    live.provider !== 'openrouter' &&
    live.id !== 'openrouter/free' &&
    !live.id.endsWith(':free') &&
    !/allam|vision|-vl\b/i.test(live.id);
  return {
    id: live.id,
    name: live.name,
    provider: live.provider,
    iconPath: iconPathByProvider[live.provider],
    contextWindow: live.contextWindow || 128_000,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
    supportsVision,
    supportsStreaming: true,
    supportsTools,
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
    'openai/gpt-oss-120b',
    DEFAULT_FAST_GEMINI_MODEL_ID,
    'command-a-03-2025',
    'nvidia/nemotron-3.5-lightning:free',
    DEFAULT_ORCHESTRATOR_MODEL_ID,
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
  requiresTools?: boolean;
}): { modelId: string; reason: string } {
  const available = params.availableProviders;
  const policy = params.routingPolicy ?? 'best_quality';

  const pickAvailable = (
    preferredOrder: string[],
    fallbackId: string
  ): string => {
    if (policy === 'privacy_first' && params.customModels && params.customModels.length > 0) {
      const enabledCustom = params.customModels.find(
        (item) =>
          item.isEnabled &&
          (!params.requiresTools || Boolean(item.supportsTools))
      );
      if (enabledCustom) return enabledCustom.id;
    }
    if (!available || available.size === 0) {
      if (params.requiresTools) {
        for (const candidateId of preferredOrder) {
          const def = getModelById(candidateId, params.customModels);
          if (def && modelSupportsTools(def)) return def.id;
        }
      }
      return preferredOrder[0] ?? fallbackId;
    }
    for (const candidateId of preferredOrder) {
      const def = getModelById(candidateId, params.customModels);
      if (
        def &&
        available.has(def.provider) &&
        (!params.requiresTools || modelSupportsTools(def))
      ) {
        return def.id;
      }
    }
    return fallbackId;
  };

  if (policy === 'fastest') {
    const fastestByIntent: Record<SmartRouteIntent, string[]> = {
      vision_multimodal: [
        'gemini-3.5-flash',
        'qwen/qwen3.8-27b',
        'command-a-vision-07-2025',
        'nvidia/nemotron-3.5-super-vl:free',
      ],
      long_doc: [
        'gemini-3.5-flash',
        'gemini-4-hydrogen',
        'nvidia/nemotron-3.5-lightning:free',
        'command-a-03-2025',
      ],
      web_search: [
        'gemini-3.5-flash',
        'openai/gpt-oss-20b',
        'command-r-plus-08-2024',
        'nvidia/nemotron-3.5-lightning:free',
      ],
      deep_coding: [
        'gemini-3.5-flash',
        'openai/gpt-oss-20b',
        'openai/gpt-oss-120b',
        'nvidia/nemotron-3.5-lightning:free',
      ],
      research_proof: [
        'openai/gpt-oss-20b',
        'gemini-3.5-flash',
        'command-a-reasoning-08-2025',
        'nvidia/nemotron-3.5-lightning:free',
      ],
      quick_qa: [
        'allam-2-7b',
        'openai/gpt-oss-20b',
        'gemini-3.5-flash-lite',
        'nvidia/nemotron-3.5-lightning:free',
      ],
      general: [
        'openai/gpt-oss-20b',
        'gemini-3.5-flash',
        'nvidia/nemotron-3.5-lightning:free',
        'command-r-plus-08-2024',
      ],
    };
    return {
      modelId: pickAvailable(fastestByIntent[params.intent], 'gemini-3.5-flash'),
      reason: 'Fastest cross-provider latency policy',
    };
  }

  if (policy === 'cheapest') {
    const cheapestByIntent: Record<SmartRouteIntent, string[]> = {
      vision_multimodal: [
        'nvidia/nemotron-3.5-super-vl:free',
        'openrouter/free',
        'gemini-3.5-flash-lite',
        'qwen/qwen3.8-27b',
      ],
      long_doc: [
        'nvidia/nemotron-3.5-lightning:free',
        'openrouter/free',
        'gemini-3.5-flash-lite',
        'openai/gpt-oss-20b',
      ],
      web_search: [
        'nvidia/nemotron-3.5-lightning:free',
        'openrouter/free',
        'allam-2-7b',
        'gemini-3.5-flash-lite',
      ],
      deep_coding: [
        'nvidia/nemotron-3.5-lightning:free',
        'nvidia/nemotron-3-ultra-550b-a55b:free',
        'openai/gpt-oss-20b',
        'gemini-3.5-flash-lite',
      ],
      research_proof: [
        'nvidia/nemotron-3-ultra-550b-a55b:free',
        'nvidia/nemotron-3.5-lightning:free',
        'gemini-3.5-flash-lite',
        'openai/gpt-oss-20b',
      ],
      quick_qa: [
        'nvidia/nemotron-3.5-lightning:free',
        'openrouter/free',
        'allam-2-7b',
        'gemini-3.5-flash-lite',
      ],
      general: [
        'openrouter/free',
        'nvidia/nemotron-3.5-lightning:free',
        'allam-2-7b',
        'gemini-3.5-flash-lite',
      ],
    };
    return {
      modelId: pickAvailable(cheapestByIntent[params.intent], 'gemini-3.5-flash-lite'),
      reason: 'Cheapest token-cost policy (free & ultra-low-cost tier)',
    };
  }

  if (policy === 'privacy_first') {
    const privacyOrder = [
      'gemini-3.5-flash',
      'command-a-03-2025',
      'openai/gpt-oss-20b',
      'gemini-4-hydrogen',
    ];
    const hasCustom = Boolean(params.customModels?.some((item) => item.isEnabled));
    return {
      modelId: pickAvailable(privacyOrder, 'gemini-3.5-flash'),
      reason: hasCustom
        ? 'Privacy-first local/custom endpoint'
        : 'Privacy-first verified API tier',
    };
  }

  switch (params.intent) {
    case 'vision_multimodal':
      return {
        modelId: pickAvailable(
          [
            'gemini-4-hydrogen',
            'command-a-vision-07-2025',
            'qwen/qwen3.8-27b',
            'nvidia/nemotron-3.5-super-vl:free',
          ],
          'gemini-4-hydrogen'
        ),
        reason: 'Multimodal vision analysis',
      };
    case 'long_doc':
      return {
        modelId: pickAvailable(
          [
            'gemini-4-hydrogen',
            'nvidia/nemotron-3-ultra-550b-a55b:free',
            'command-a-03-2025',
            'openai/gpt-oss-120b',
          ],
          'gemini-4-hydrogen'
        ),
        reason: '1M-context long document synthesis',
      };
    case 'web_search':
      return {
        modelId: pickAvailable(
          [
            'command-a-03-2025',
            'gemini-4-hydrogen',
            'openai/gpt-oss-120b',
            'nvidia/nemotron-3.5-lightning:free',
          ],
          'gemini-4-hydrogen'
        ),
        reason: 'Web-grounded RAG synthesis & citations (Cohere Command A)',
      };
    case 'deep_coding':
      return {
        modelId: pickAvailable(
          [
            'openai/gpt-oss-120b',
            'gemini-4-hydrogen',
            'gemini-3.5-flash',
            'nvidia/nemotron-3-ultra-550b-a55b:free',
            'command-a-03-2025',
          ],
          'gemini-4-hydrogen'
        ),
        reason: 'High-throughput engineering & debugging (Groq GPT-OSS 120B)',
      };
    case 'research_proof':
      return {
        modelId: pickAvailable(
          [
            'command-a-reasoning-08-2025',
            'command-a-plus-05-2026',
            'gemini-4-hydrogen',
            'openai/gpt-oss-120b',
            'nvidia/nemotron-3-ultra-550b-a55b:free',
          ],
          'gemini-4-hydrogen'
        ),
        reason: 'Deep analytical reasoning & verification (Cohere Reasoning)',
      };
    case 'quick_qa':
      return {
        modelId: pickAvailable(
          [
            'allam-2-7b',
            'openai/gpt-oss-20b',
            'gemini-3.5-flash-lite',
            'nvidia/nemotron-3.5-lightning:free',
            'command-r-plus-08-2024',
          ],
          'gemini-3.5-flash-lite'
        ),
        reason: 'Sub-150ms lightweight Q&A (Groq)',
      };
    default:
      return {
        modelId: pickAvailable(
          [
            'gemini-4-hydrogen',
            'command-a-03-2025',
            'openai/gpt-oss-120b',
            'openrouter/free',
          ],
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
  requiresTools?: boolean;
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
    requiresTools: params.requiresTools,
  });

  return { ...picked, intent };
}

/**
 * Tiered pricing calculation returning `null` for unknown or unpriced custom models.
 */
const BYOK_DISCOVERED_PRICING: Record<
  string,
  Pick<ModelDefinition, 'inputCostPer1M' | 'outputCostPer1M' | 'pricingTiers'>
> = {
  'gpt-6.2-astra': {
    inputCostPer1M: 3.5,
    outputCostPer1M: 14.0,
    pricingTiers: [
      { upToPromptTokens: 272_000, inputCostPer1M: 3.5, outputCostPer1M: 14.0, cachedInputMultiplier: 0.1 },
      { upToPromptTokens: Infinity, inputCostPer1M: 7.0, outputCostPer1M: 21.0, cachedInputMultiplier: 0.1 },
    ],
  },
  'gpt-6.2-sol': {
    inputCostPer1M: 1.75,
    outputCostPer1M: 7.0,
    pricingTiers: [
      { upToPromptTokens: 272_000, inputCostPer1M: 1.75, outputCostPer1M: 7.0, cachedInputMultiplier: 0.1 },
      { upToPromptTokens: Infinity, inputCostPer1M: 3.5, outputCostPer1M: 10.5, cachedInputMultiplier: 0.1 },
    ],
  },
  'claude-sonnet-5-5': {
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
    pricingTiers: [
      { upToPromptTokens: 200_000, inputCostPer1M: 3.0, outputCostPer1M: 15.0, cachedInputMultiplier: 0.1 },
      { upToPromptTokens: Infinity, inputCostPer1M: 6.0, outputCostPer1M: 22.5, cachedInputMultiplier: 0.1 },
    ],
  },
  'claude-opus-5-5': {
    inputCostPer1M: 10.0,
    outputCostPer1M: 30.0,
    pricingTiers: [
      { upToPromptTokens: 200_000, inputCostPer1M: 10.0, outputCostPer1M: 30.0, cachedInputMultiplier: 0.1 },
      { upToPromptTokens: Infinity, inputCostPer1M: 15.0, outputCostPer1M: 45.0, cachedInputMultiplier: 0.1 },
    ],
  },
  'claude-haiku-5-5': {
    inputCostPer1M: 0.8,
    outputCostPer1M: 4.0,
    pricingTiers: [
      { upToPromptTokens: 100_000, inputCostPer1M: 0.8, outputCostPer1M: 4.0, cachedInputMultiplier: 0.1 },
      { upToPromptTokens: Infinity, inputCostPer1M: 1.6, outputCostPer1M: 6.0, cachedInputMultiplier: 0.1 },
    ],
  },
};

export function calculateCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
  options?: {
    cachedTokens?: number;
    reasoningTokens?: number;
  }
): number | null {
  const directModel = getModelById(modelId);
  const byokPricing = BYOK_DISCOVERED_PRICING[modelId.trim()];
  const model =
    directModel ??
    (byokPricing
      ? { ...byokPricing, provider: 'custom' as AIProvider }
      : getModelById(normalizeModelId(modelId)));
  if (
    !model ||
    (!byokPricing &&
      model.provider === 'custom' &&
      model.inputCostPer1M === 0 &&
      model.outputCostPer1M === 0)
  ) {
    return null;
  }

  const safePrompt = Math.max(0, Number.isFinite(promptTokens) ? promptTokens : 0);
  const safeCompletion = Math.max(0, Number.isFinite(completionTokens) ? completionTokens : 0);
  const safeCached = Math.min(
    safePrompt,
    Math.max(0, Number.isFinite(options?.cachedTokens) ? (options?.cachedTokens ?? 0) : 0)
  );
  const safeReasoning = Math.min(
    safeCompletion,
    Math.max(0, Number.isFinite(options?.reasoningTokens) ? (options?.reasoningTokens ?? 0) : 0)
  );

  const tier = model.pricingTiers?.find((t) => safePrompt <= t.upToPromptTokens);
  const inputRate = tier?.inputCostPer1M ?? model.inputCostPer1M;
  const outputRate = tier?.outputCostPer1M ?? model.outputCostPer1M;
  const cachedMult = tier?.cachedInputMultiplier ?? 0.25;
  const reasoningRate = tier?.reasoningOutputPer1M ?? outputRate;

  const billableUncachedPrompt = Math.max(0, safePrompt - safeCached);
  const regularCompletion = Math.max(0, safeCompletion - safeReasoning);

  const inputCost =
    (billableUncachedPrompt / 1_000_000) * inputRate +
    (safeCached / 1_000_000) * inputRate * cachedMult;
  const outputCost =
    (regularCompletion / 1_000_000) * outputRate +
    (safeReasoning / 1_000_000) * reasoningRate;

  return Number((inputCost + outputCost).toFixed(6));
}

export function formatCostUsd(costUsd: number | null | undefined): string {
  if (costUsd === null || costUsd === undefined || !Number.isFinite(costUsd)) {
    return 'n/a';
  }
  return `$${costUsd.toFixed(costUsd < 0.01 ? 5 : 4)}`;
}

export function estimateCostUsd(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
  options?: { cachedTokens?: number; reasoningTokens?: number }
): number {
  return calculateCostUsd(modelId, promptTokens, completionTokens, options) ?? 0;
}

export function resolveModelAvailabilityStatus(params: {
  model: {
    id: string;
    provider: AIProvider | string;
    isAutoRoute?: boolean;
    deprecated?: boolean;
  };
  isOnline: boolean;
  connectedProviders: string[];
  providerStatuses?: Record<string, ProviderStatusSummary>;
  rateLimitedUntilByProvider?: Record<string, number>;
  liveFetchedModels?: LiveFetchedModel[];
  customModels?: CustomModelItem[];
  nowMs?: number;
}): {
  status: ProviderAvailabilityStatus;
  liveVerified: boolean;
  reason: string;
} {
  const { model, isOnline, connectedProviders, providerStatuses, liveFetchedModels } = params;
  if (model.isAutoRoute || model.id === AUTO_ROUTE_MODEL_ID) {
    return { status: 'available', liveVerified: true, reason: 'Intelligent routing enabled' };
  }
  if (model.deprecated || isRetiredModelId(model.id)) {
    return { status: 'deprecated', liveVerified: false, reason: 'Model ID retired upstream' };
  }
  if (!isOnline) {
    return { status: 'offline', liveVerified: false, reason: 'Browser is offline' };
  }

  const now = params.nowMs ?? Date.now();
  const limitedUntil = params.rateLimitedUntilByProvider?.[model.provider] ?? 0;
  if (limitedUntil > now) {
    return {
      status: 'rate_limited',
      liveVerified: false,
      reason: 'Temporarily rate-limited upstream',
    };
  }

  if (model.provider === 'custom') {
    const enabled = (params.customModels ?? []).some((m) => m.id === model.id && m.isEnabled);
    return enabled
      ? { status: 'available', liveVerified: true, reason: 'Custom endpoint enabled' }
      : { status: 'missing_key', liveVerified: false, reason: 'Custom endpoint disabled or missing' };
  }

  const providerSummary = providerStatuses?.[model.provider];
  if (providerSummary) {
    if (providerSummary.status !== 'available') {
      return {
        status: providerSummary.status,
        liveVerified: false,
        reason: providerSummary.error ?? `Provider status: ${providerSummary.status}`,
      };
    }
    const verifiedSet = new Set(providerSummary.verifiedModelIds);
    const listedInLive =
      verifiedSet.has(model.id) ||
      (liveFetchedModels ?? []).some(
        (lm) => lm.provider === model.provider && lm.id === model.id
      );
    if (providerSummary.liveModelsCount > 0 && !listedInLive) {
      return {
        status: 'deprecated',
        liveVerified: false,
        reason: `${model.id} was not returned by live ${model.provider} discovery`,
      };
    }
    return { status: 'available', liveVerified: true, reason: 'Verified via provider key' };
  }

  const connected = connectedProviders.includes(model.provider);
  return connected
    ? { status: 'available', liveVerified: true, reason: 'Provider credential configured' }
    : {
        status: 'missing_key',
        liveVerified: false,
        reason: `No ${model.provider} API key configured`,
      };
}
