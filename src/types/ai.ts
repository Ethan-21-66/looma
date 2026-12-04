import type { ArtifactType, MessageRole, ThreadMode } from './database';

export type AIProvider =
  | 'gemini'
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'kling'
  | 'custom';

export type ProviderAvailabilityStatus =
  | 'available'
  | 'missing_key'
  | 'rate_limited'
  | 'offline';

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
  provider: 'gemini' | 'openai' | 'anthropic' | 'openrouter';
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
  supportsVision: boolean;
  supportsStreaming: boolean;
  supportsTools?: boolean;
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
  chunkCount?: number;
}

export interface CitationRef {
  title: string;
  url: string;
  snippet: string;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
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

export interface ErrorFallbackInfo {
  requestedModelId: string;
  resolvedModelId: string;
  reason: string;
}

export interface UnifiedMessage {
  id: string;
  threadId: string;
  role: MessageRole;
  content: string;
  modelId: string | null;
  autoRouted?: boolean;
  orchestratedBy?: string;
  isError?: boolean;
  compareGroupId?: string | null;
  isSynthesized?: boolean;
  attachments: AttachmentRef[];
  citations: CitationRef[];
  tokenUsage?: TokenUsage | null;
  fallbackInfo?: ErrorFallbackInfo | null;
  isPinned?: boolean;
  thinking?: string;
  thinkingDurationMs?: number;
  feedback?: MessageFeedback | null;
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
  versions: ArtifactVersionSnapshot[];
  updatedAt: string;
}

export type ChatSSEEvent =
  | {
      type: 'meta';
      threadId: string;
      modelId: string;
      requestedModelId: string;
      fallbackUsed: boolean;
      fallbackReason?: string;
      autoRouted?: boolean;
      orchestratedBy?: string;
      keySource: 'byok' | 'env' | 'mock';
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
    }
  | {
      type: 'done';
      threadId: string;
      modelId: string;
      fallbackUsed: boolean;
    };

export type CompareSSEEvent =
  | {
      type: 'citations';
      citations: CitationRef[];
    }
  | {
      type: 'column-meta';
      threadId: string;
      compareGroupId: string;
      modelId: string;
      requestedModelId: string;
      fallbackUsed: boolean;
      fallbackReason?: string;
      keySource: 'byok' | 'env' | 'mock';
    }
  | {
      type: 'column-delta';
      modelId: string;
      text: string;
    }
  | {
      type: 'column-usage';
      modelId: string;
      usage: TokenUsage;
    }
  | {
      type: 'column-error';
      modelId: string;
      message: string;
    }
  | {
      type: 'column-done';
      modelId: string;
      fallbackUsed: boolean;
    }
  | {
      type: 'done';
      threadId: string;
      compareGroupId: string;
    };
