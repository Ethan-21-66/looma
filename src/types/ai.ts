import type { ArtifactType, MessageRole, ThreadMode } from './database';

export type AIProvider =
  | 'gemini'
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'mistral'
  | 'cohere'
  | 'kling'
  | 'custom';

export type ProviderAvailabilityStatus =
  | 'available'
  | 'missing_key'
  | 'invalid_key'
  | 'rate_limited'
  | 'deprecated'
  | 'error'
  | 'offline';

export interface ProviderStatusSummary {
  provider: AIProvider;
  status: ProviderAvailabilityStatus;
  liveModelsCount: number;
  verifiedModelIds: string[];
  error?: string;
  checkedAt?: string;
}

export interface ModelPricingTier {
  upToPromptTokens: number;
  inputCostPer1M: number;
  outputCostPer1M: number;
  cachedInputMultiplier?: number;
  reasoningOutputPer1M?: number;
}

export interface PinnedContextItem {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

export type ModelInferencePreset = 'precise' | 'balanced' | 'creative' | 'custom';

export interface ModelInferenceParams {
  temperature: number;
  maxOutputTokens: number;
  topP: number;
  preset: ModelInferencePreset;
}

export interface MessageFeedback {
  rating: 'up' | 'down';
  reason?: string;
  updatedAt: string;
}

export interface LiveFetchedModel {
  id: string;
  name: string;
  provider:
    | 'gemini'
    | 'openai'
    | 'anthropic'
    | 'openrouter'
    | 'groq'
    | 'mistral'
    | 'cohere';
  contextWindow: number;
}

export interface WorkspaceItem {
  id: string;
  name: string;
  icon: string;
  color: string;
  systemPrompt: string | null;
  sortOrder: number;
}

export interface CustomModelItem {
  id: string;
  providerId: string;
  providerName: string;
  baseUrl: string;
  modelSlug: string;
  displayName: string;
  contextWindow: number;
  supportsVision: boolean;
  supportsTools?: boolean;
  isEnabled: boolean;
  hasApiKey: boolean;
}

export interface CustomProviderItem {
  id: string;
  name: string;
  baseUrl: string;
  keyHint: string | null;
  hasApiKey: boolean;
  models: CustomModelItem[];
}

export interface ModelDefinition {
  id: string;
  name: string;
  provider: AIProvider;
  iconPath: string;
  contextWindow: number;
  inputCostPer1M: number;
  outputCostPer1M: number;
  pricingTiers?: ModelPricingTier[];
  deprecated?: boolean;
  supportsVision: boolean;
  supportsStreaming: boolean;
  supportsTools: boolean;
  modes: ThreadMode[];
  badge?: string;
  description: string;
  isAutoRoute?: boolean;
  customProviderId?: string;
  customBaseUrl?: string;
  customModelSlug?: string;
  customProviderName?: string;
}

export interface AttachmentRef {
  name: string;
  type: string;
  storagePath: string;
  size: number;
  kind?: 'image' | 'document';
  dataUrl?: string;
  signedUrl?: string;
  chunkCount?: number;
  useFullDocument?: boolean;
}

export interface CitationRef {
  title: string;
  url: string;
  snippet: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  estimatedCostUsd: number;
}

export interface PromptPresetItem {
  id: string;
  command: string;
  title: string;
  mode: 'chat' | 'compare';
  prompt: string;
}

export interface UsageEventRecord {
  id: string;
  threadId: string | null;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  createdAt: string;
}

export interface HandoffLedger {
  goal: string;
  decisions: string[];
  constraints: string[];
  currentState: string;
  openQuestions: string[];
  lastModelId: string;
  updatedAt: string;
}

export interface RoutingMetadata {
  model: string;
  reason: string;
  status: 'routed' | 'fallback';
  failedModel?: string;
  failureCode?: string;
  capabilityWarning?: string;
  restarted?: boolean;
}

export interface ErrorFallbackInfo {
  requestedModelId: string;
  resolvedModelId: string;
  reason: string;
  requestId?: string;
  failedModelId?: string;
  failureCode?: string;
  rawError?: string;
  restarted?: boolean;
  capabilityWarning?: string;
}

export type RoutingPolicy =
  | 'best_quality'
  | 'fastest'
  | 'cheapest'
  | 'privacy_first';

export interface RoutingLogEntry {
  id: string;
  threadId: string | null;
  promptPreview: string;
  selectedModelId: string;
  policy: RoutingPolicy;
  reason: string;
  orchestratorSource?: 'llm' | 'heuristic';
  estimatedCostUsd: number;
  baselineCostUsd: number;
  estimatedSavingsUsd: number;
  createdAt: string;
}

export interface CompareVoteRecord {
  compareGroupId: string;
  winnerModelId: string;
  models: string[];
  note?: string;
  promptPreview?: string;
  votedAt: string;
}

export interface JudgeModelScore {
  modelId: string;
  score: number;
  reasoning: string;
}

export interface JudgeEvaluationResult {
  winnerModelId: string;
  summary: string;
  criteria: string;
  evaluatedBy: string;
  scores: JudgeModelScore[];
}

export interface SavedCompareLineup {
  id: string;
  name: string;
  models: string[];
  isPreset?: boolean;
}

export interface ArtifactFileEntry {
  path: string;
  language: string | null;
  content: string;
}

export interface ToolCallRecord {
  id: string;
  kind: 'web_search' | 'canvas_update' | 'rag_lookup';
  title: string;
  summary: string;
  status: 'running' | 'complete' | 'error';
  details?: string[];
  createdAt?: string;
}

export interface UploadSecurityScanReport {
  scanned: boolean;
  engine: 'virustotal' | 'magic-byte-fallback';
  status: 'clean' | 'verified-fallback';
  note: string;
}

export interface UnifiedMessage {
  id: string;
  threadId: string;
  role: MessageRole;
  content: string;
  modelId: string | null;
  status?: 'streaming' | 'complete' | 'stopped';
  autoRouted?: boolean;
  routing?: RoutingMetadata | null;
  routingReason?: string;
  routingPolicy?: RoutingPolicy;
  orchestratedBy?: string;
  isError?: boolean;
  compareGroupId?: string | null;
  compareLatencyMs?: number;
  isSynthesized?: boolean;
  attachments: AttachmentRef[];
  citations: CitationRef[];
  toolCalls?: ToolCallRecord[];
  tokenUsage?: TokenUsage | null;
  fallbackInfo?: ErrorFallbackInfo | null;
  isPinned?: boolean;
  thinking?: string;
  thinkingDurationMs?: number;
  feedback?: MessageFeedback | null;
  parentMessageId?: string | null;
  branchIndex?: number;
  branchAnchorId?: string;
  createdAt: string;
}

export interface ArtifactVersionSnapshot {
  versionNumber: number;
  content: string | null;
  mediaUrl: string | null;
  promptNote: string | null;
  createdAt: string;
}

export interface UnifiedArtifact {
  id: string;
  threadId: string;
  title: string;
  artifactType: ArtifactType;
  language: string | null;
  currentVersion: number;
  selectedVersion: number;
  content: string | null;
  mediaUrl: string | null;
  googleDocUrl: string | null;
  shareToken?: string | null;
  versions: ArtifactVersionSnapshot[];
  files?: ArtifactFileEntry[];
  activeFilePath?: string;
  updatedAt: string;
}

export type ChatSSEEvent =
  | {
      type: 'meta';
      threadId: string;
      modelId: string;
      resolvedModel?: string;
      requestedModelId: string;
      startedAt?: number;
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
      keySource: 'byok' | 'env' | 'mock' | 'resolving';
    }
  | {
      type: 'title';
      threadId: string;
      title: string;
    }
  | {
      type: 'tool_call';
      toolCall: ToolCallRecord;
    }
  | {
      type: 'citations';
      citations: CitationRef[];
    }
  | {
      type: 'delta';
      text: string;
    }
  | {
      type: 'usage';
      usage: TokenUsage;
    }
  | {
      type: 'error';
      code: string;
      message: string;
      rawDetails?: string;
    }
  | {
      type: 'done';
      threadId: string;
      modelId: string;
      fallbackUsed: boolean;
      status?: 'complete' | 'stopped';
    };

export type CompareSSEEvent =
  | {
      type: 'citations';
      citations: CitationRef[];
    }
  | {
      type: 'column-meta';
      columnId?: string;
      threadId: string;
      compareGroupId: string;
      modelId: string;
      resolvedModelId?: string;
      requestedModelId: string;
      fallbackUsed: boolean;
      fallbackReason?: string;
      keySource: 'byok' | 'env' | 'mock';
    }
  | {
      type: 'column-delta';
      columnId?: string;
      modelId: string;
      text: string;
    }
  | {
      type: 'column-usage';
      columnId?: string;
      modelId: string;
      usage: TokenUsage;
      tokens?: number;
      costUsd?: number;
    }
  | {
      type: 'column-error';
      columnId?: string;
      modelId: string;
      message: string;
      error?: string;
    }
  | {
      type: 'column-done';
      columnId?: string;
      modelId: string;
      resolvedModelId?: string;
      fallbackUsed: boolean;
      latencyMs?: number;
      tokens?: number;
      costUsd?: number;
    }
  | {
      type: 'synthesize-meta';
      threadId: string;
      compareGroupId: string;
      modelId: string;
      messageId: string;
    }
  | {
      type: 'synthesize-delta';
      text: string;
    }
  | {
      type: 'synthesize-done';
      threadId: string;
      compareGroupId: string;
      messageId: string;
      modelId: string;
      tokenUsage: TokenUsage;
    }
  | {
      type: 'synthesize-error';
      code: string;
      message: string;
    }
  | {
      type: 'done';
      threadId: string;
      compareGroupId: string;
    };
