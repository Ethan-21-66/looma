import type { ArtifactType, MessageRole, ThreadMode } from './database';

export type AIProvider =
  | 'gemini'
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'kling';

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
  modes: ThreadMode[];
  badge?: string;
  description: string;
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
  compareGroupId?: string | null;
  isSynthesized?: boolean;
  attachments: AttachmentRef[];
  citations: CitationRef[];
  tokenUsage?: TokenUsage | null;
  fallbackInfo?: ErrorFallbackInfo | null;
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
