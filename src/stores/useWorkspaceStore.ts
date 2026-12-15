'use client';

import { toast } from 'sonner';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import type {
  ChatRequestInput,
  CompareRequestInput,
} from '@/lib/api/contracts';
import type {
  KlingCameraMotion,
  KlingModelVersion,
  KlingStylePreset,
  MediaGenerationTask,
  MediaResolution,
} from '@/lib/ai/kling';
import {
  DEFAULT_COMPARE_MODELS,
  DEFAULT_MODEL_ID,
  DEFAULT_ORCHESTRATOR_MODEL_ID,
  estimateCostUsd,
  getModelById,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import { createSseEventParser } from '@/lib/ai/sse-parser';
import {
  appendStreamingBufferText,
  clearStreamingBuffer,
  getStreamingBufferText,
} from '@/lib/ai/streaming-bus';
import { createStreamCoalescer } from '@/lib/ai/stream-coalescer';
import { truncateOnWordBoundary } from '@/lib/utils';
import type {
  ArtifactFileEntry,
  AttachmentRef,
  ChatSSEEvent,
  CitationRef,
  CompareSSEEvent,
  CompareVoteRecord,
  CustomModelItem,
  CustomProviderItem,
  ErrorFallbackInfo,
  HandoffLedger,
  JudgeEvaluationResult,
  LiveFetchedModel,
  MessageFeedback,
  ModelInferenceParams,
  ModelInferencePreset,
  PinnedContextItem,
  PromptPresetItem,
  ProviderStatusSummary,
  RoutingLogEntry,
  RoutingPolicy,
  SavedCompareLineup,
  TokenUsage,
  UnifiedArtifact,
  UnifiedMessage,
  UsageEventRecord,
  WorkspaceItem,
} from '@/types/ai';
import type { ArtifactType, ThreadMode } from '@/types/database';

const PREFS_BROADCAST_CHANNEL_NAME = 'looma-prefs-sync';
let prefsBroadcastChannel: BroadcastChannel | null = null;

function getPrefsBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!prefsBroadcastChannel) {
    prefsBroadcastChannel = new BroadcastChannel(PREFS_BROADCAST_CHANNEL_NAME);
  }
  return prefsBroadcastChannel;
}

function broadcastPrefsChange(patch: {
  routingPolicy?: RoutingPolicy;
  privacyMode?: boolean;
  budgetCapUsd?: number | null;
  dailyBudgetCapUsd?: number | null;
  onboardingCompleted?: boolean;
  ambientMotion?: boolean;
  reducedMotionOverride?: boolean;
  themePreference?: 'dark' | 'light' | null;
}): void {
  try {
    getPrefsBroadcastChannel()?.postMessage({
      type: 'prefs_updated',
      patch,
    });
  } catch {
    // BroadcastChannel unsupported or closed
  }
}

let clerkSessionSignedIn = process.env.VITEST === 'true';

export function isClerkSessionSignedIn(): boolean {
  return clerkSessionSignedIn;
}

const clerkSessionListeners = new Set<(signedIn: boolean) => void>();

export function setClerkSessionSignedIn(signedIn: boolean): void {
  const changed = clerkSessionSignedIn !== signedIn;
  clerkSessionSignedIn = signedIn;
  if (changed) {
    for (const listener of clerkSessionListeners) {
      try {
        listener(signedIn);
      } catch {
        // Ignore listener errors
      }
    }
  }
}

export function subscribeClerkSessionChange(
  listener: (signedIn: boolean) => void
): () => void {
  clerkSessionListeners.add(listener);
  return () => {
    clerkSessionListeners.delete(listener);
  };
}

function persistProfilePrefsToServer(patch: {
  routingPolicy?: RoutingPolicy;
  privacyMode?: boolean;
  budgetCapUsd?: number | null;
  dailyBudgetCapUsd?: number | null;
  onboardingCompleted?: boolean;
  ambientMotion?: boolean;
  reducedMotionOverride?: boolean;
  themePreference?: 'dark' | 'light' | null;
}): void {
  if (
    !clerkSessionSignedIn ||
    typeof window === 'undefined' ||
    typeof fetch !== 'function'
  ) {
    return;
  }
  void fetch('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  }).catch(() => {});
}

export function syncThemePreference(theme: 'dark' | 'light'): void {
  persistProfilePrefsToServer({ themePreference: theme });
  broadcastPrefsChange({ themePreference: theme });
}

export interface SafeStorageLike {
  getItem: (name: string) => string | null;
  setItem: (name: string, value: string) => void;
  removeItem: (name: string) => void;
}

export function createSafeLocalStorage(
  backing?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
): SafeStorageLike {
  const memoryFallback = new Map<string, string>();
  const resolveStorage = () => {
    if (backing !== undefined) return backing;
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  };

  let pendingTimer: number | null = null;
  let pendingWrite: { name: string; value: string } | null = null;
  let flushRegistered = false;

  const flushPendingWrite = () => {
    if (pendingTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (!pendingWrite) return;
    const { name, value } = pendingWrite;
    pendingWrite = null;
    try {
      const target = resolveStorage();
      target?.setItem(name, value);
    } catch {
      // Swallow QuotaExceededError / SecurityError so store mutations stay responsive in memory
    }
  };

  return {
    getItem: (name) => {
      try {
        const target = resolveStorage();
        if (target) {
          const val = target.getItem(name);
          if (val !== null) return val;
        }
      } catch {
        // Safari Private Mode / blocked storage fallback
      }
      return memoryFallback.get(name) ?? null;
    },
    setItem: (name, value) => {
      memoryFallback.set(name, value);
      if (backing !== undefined || typeof window === 'undefined') {
        try {
          const target = resolveStorage();
          target?.setItem(name, value);
        } catch {
          // Swallow QuotaExceededError / SecurityError so store mutations stay responsive in memory
        }
        return;
      }
      pendingWrite = { name, value };
      if (!flushRegistered) {
        flushRegistered = true;
        window.addEventListener('pagehide', flushPendingWrite);
      }
      if (pendingTimer !== null) {
        window.clearTimeout(pendingTimer);
      }
      pendingTimer = window.setTimeout(flushPendingWrite, 320);
    },
    removeItem: (name) => {
      memoryFallback.delete(name);
      if (pendingWrite?.name === name) {
        pendingWrite = null;
      }
      try {
        const target = resolveStorage();
        target?.removeItem(name);
      } catch {
        // Ignore restricted storage removal error
      }
    },
  };
}

export function migrateWorkspaceStoreState(
  persistedState: unknown
): Record<string, unknown> {
  if (!persistedState || typeof persistedState !== 'object') {
    return {};
  }
  const s = { ...(persistedState as Record<string, unknown>) };

  if (typeof s.activeModel === 'string') {
    s.activeModel = resolveActiveModelId(s.activeModel);
  }
  if (typeof s.orchestratorModel === 'string') {
    s.orchestratorModel = resolveActiveModelId(s.orchestratorModel);
  }
  if (Array.isArray(s.compareModels)) {
    const normalizedCompare = Array.from(
      new Set(
        s.compareModels
          .filter((x): x is string => typeof x === 'string')
          .map(resolveActiveModelId)
      )
    );
    s.compareModels =
      normalizedCompare.length >= 2
        ? normalizedCompare
        : [...DEFAULT_COMPARE_MODELS];
  }
  if (Array.isArray(s.favoriteModels)) {
    s.favoriteModels = s.favoriteModels
      .filter((x): x is string => typeof x === 'string')
      .map(resolveActiveModelId);
  }
  if (Array.isArray(s.recentModels)) {
    s.recentModels = s.recentModels
      .filter((x): x is string => typeof x === 'string')
      .map(resolveActiveModelId)
      .slice(0, 6);
  }
  if (Array.isArray(s.threads)) {
    s.threads = s.threads.map((t) => {
      if (!t || typeof t !== 'object') return t;
      const thread = t as Record<string, unknown>;
      return {
        ...thread,
        activeModel:
          typeof thread.activeModel === 'string'
            ? resolveActiveModelId(thread.activeModel)
            : DEFAULT_MODEL_ID,
      };
    });
  }
  if (Array.isArray(s.promptHistory)) {
    s.promptHistory = s.promptHistory.slice(-50);
  }
  if (Array.isArray(s.routingLogs)) {
    s.routingLogs = s.routingLogs.slice(0, 80);
  }
  if (Array.isArray(s.usageEvents)) {
    s.usageEvents = s.usageEvents.slice(0, 200);
  }

  return s;
}

export interface WorkspaceThread {
  id: string;
  workspaceId: string;
  title: string;
  activeModel: string;
  mode: ThreadMode;
  isPinned?: boolean;
  systemPrompt?: string | null;
  updatedAt: string;
}

export interface MessageBranchRecord {
  anchorId: string;
  branches: UnifiedMessage[][];
  activeIndex: number;
}

export const DEFAULT_MODEL_PARAMS: ModelInferenceParams = {
  temperature: 0.7,
  maxOutputTokens: 4096,
  topP: 0.95,
  preset: 'balanced',
};

export const MODEL_PARAM_PRESETS: Record<
  Exclude<ModelInferencePreset, 'custom'>,
  Omit<ModelInferenceParams, 'preset'>
> = {
  precise: { temperature: 0.1, maxOutputTokens: 4096, topP: 0.85 },
  balanced: { temperature: 0.7, maxOutputTokens: 4096, topP: 0.95 },
  creative: { temperature: 1.0, maxOutputTokens: 8192, topP: 0.98 },
};

export interface ModelSessionUsage {
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  costUsd: number;
}

export interface TrashedThreadRecord {
  thread: WorkspaceThread;
  messages: UnifiedMessage[];
  handoff?: HandoffLedger | null;
  trashedAt: string;
}

export const DEFAULT_PROMPT_PRESETS: PromptPresetItem[] = [
  {
    id: 'preset-compare-architecture',
    command: '/compare',
    title: 'Architecture Trade-offs',
    mode: 'compare',
    prompt:
      '/compare Evaluate architectural trade-offs, latency, cost, and operational complexity for: ',
  },
  {
    id: 'preset-summarize-brief',
    command: '/summarize',
    title: 'Executive Brief',
    mode: 'chat',
    prompt:
      '/summarize Distill this into an executive summary with key decisions, risks, and next steps:\n\n',
  },
  {
    id: 'preset-canvas-spec',
    command: '/canvas',
    title: 'Interactive Prototype',
    mode: 'chat',
    prompt:
      '/canvas Create a clean, responsive interactive HTML/CSS/JS prototype for: ',
  },
  {
    id: 'preset-code-review',
    command: '/review',
    title: 'Code Review Template',
    mode: 'chat',
    prompt:
      'Review this {{language}} implementation focusing on {{focus}} and security edge cases:\n\n',
  },
];

export interface PendingRetryPayload {
  threadId: string;
  content: string;
  attachments: AttachmentRef[];
  modelIdOverride?: string;
}

export type StudioMediaItem = MediaGenerationTask & {
  isFavorite?: boolean;
};

export interface StudioReuseSettings {
  draftKey: string;
  prompt: string;
  mediaType: 'image' | 'video';
  aspectRatio: string;
  sourceImageUrl?: string;
  modelVersion?: KlingModelVersion;
  count?: number;
  negativePrompt?: string;
  seed?: number;
  stylePreset?: KlingStylePreset;
  duration?: '5' | '10';
  resolution?: MediaResolution;
  cameraMotion?: KlingCameraMotion;
}

export interface CanvasConsoleEntry {
  id: string;
  level: 'log' | 'warn' | 'error';
  message: string;
  timestamp: string;
}

export const DEFAULT_COMPARE_LINEUPS: SavedCompareLineup[] = [
  {
    id: 'preset-coding-trio',
    name: 'Gemini Flagship vs Flash',
    models: ['gemini-4-hydrogen', 'gemini-3.5-flash'],
    isPreset: true,
  },
  {
    id: 'preset-cheap-fast',
    name: 'Cheap & Fast',
    models: ['gemini-3.5-flash-lite', 'gemini-3.5-flash'],
    isPreset: true,
  },
  {
    id: 'preset-frontier-quad',
    name: 'Full Verified Trio',
    models: ['gemini-4-hydrogen', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'],
    isPreset: true,
  },
];

const DEFAULT_WORKSPACES: WorkspaceItem[] = [
  {
    id: 'ws-general',
    name: 'General',
    icon: 'folder',
    color: '#E04422',
    systemPrompt: 'Provide clear, well-structured, concise answers.',
    sortOrder: 0,
  },
  {
    id: 'ws-engineering',
    name: 'Engineering',
    icon: 'code',
    color: '#10B981',
    systemPrompt:
      'Focus on clean architecture, type-safe production code, edge cases, and verifiable commands.',
    sortOrder: 1,
  },
  {
    id: 'ws-research',
    name: 'Research',
    icon: 'compass',
    color: '#F59E0B',
    systemPrompt:
      'Prioritize verified facts, compare tradeoffs objectively, and cite sources clearly.',
    sortOrder: 2,
  },
];

export interface WorkspaceState {
  activeModel: string;
  orchestratorModel: string;
  compareModels: string[];
  mode: ThreadMode;
  isLeftRailCollapsed: boolean;
  isMobileRailOpen: boolean;
  isCanvasOpen: boolean;
  tavilyEnabled: boolean;
  activeWorkspaceId: string;
  workspaces: WorkspaceItem[];
  activeThreadId: string | null;
  drafts: Record<string, string>;
  sessionTokens: number;
  sessionInputTokens: number;
  sessionOutputTokens: number;
  sessionCachedTokens: number;
  sessionCostUsd: number;
  sessionUsageByModel: Record<string, ModelSessionUsage>;
  usageEvents: UsageEventRecord[];
  budgetCapUsd: number | null;
  dailyBudgetCapUsd: number | null;
  workspaceBudgetCaps: Record<string, number>;
  hasCompletedOnboarding: boolean;
  setupChecklistDismissed: boolean;
  isTourOpen: boolean;
  tourStep: number;
  isCommandPaletteOpen: boolean;
  isShortcutsModalOpen: boolean;
  recentPaletteIds: string[];
  leftRailWidthPx: number;
  privacyMode: boolean;
  demoPreviewMode: boolean;
  reducedMotionOverride: boolean;
  trashedThreads: TrashedThreadRecord[];
  promptPresets: PromptPresetItem[];

  // Appearance & Custom Providers
  ambientMotion: boolean;
  studioMode: 't2i' | 'i2v' | 'i2i';
  connectedProviders: string[];
  customProviders: CustomProviderItem[];
  customModels: CustomModelItem[];
  liveFetchedModels: LiveFetchedModel[];
  providerStatuses: Record<string, ProviderStatusSummary>;
  liveModelsFetchedAt: string | null;
  liveModelsCacheHit: boolean;

  // Chat, Compare & Handoff state
  threads: WorkspaceThread[];
  messagesByThread: Record<string, UnifiedMessage[]>;
  branchesByThread: Record<string, Record<string, MessageBranchRecord>>;
  handoffByThread: Record<string, HandoffLedger>;
  pinnedContextByThread: Record<string, PinnedContextItem[]>;
  modelParams: ModelInferenceParams;
  favoriteModels: string[];
  recentModels: string[];
  rateLimitedUntilByProvider: Record<string, number>;
  promptHistory: string[];
  streamingThreadId: string | null;
  synthesizingGroupId: string | null;
  lastFallbackNotice: ErrorFallbackInfo | null;
  lastErrorMessage: string | null;
  lastErrorRawDetails: string | null;
  lastRetryPayload: PendingRetryPayload | null;
  activeAbortController: AbortController | null;

  // Living Canvas & Studio state
  artifactsById: Record<string, UnifiedArtifact>;
  activeArtifactId: string | null;
  canvasSelectedSnippet: string | null;
  canvasConsoleLogs: CanvasConsoleEntry[];
  studioItems: StudioMediaItem[];
  studioReuseDraft: StudioReuseSettings | null;

  // Smart Routing & Compare Sprint 2 state
  routingPolicy: RoutingPolicy;
  routingLogs: RoutingLogEntry[];
  savedCompareLineups: SavedCompareLineup[];
  compareVotes: Record<string, CompareVoteRecord>;
  compareBlindByGroup: Record<string, boolean>;
  compareJudgeByGroup: Record<string, JudgeEvaluationResult>;

  setActiveModel: (modelId: string) => void;
  setOrchestratorModel: (modelId: string) => void;
  setRoutingPolicy: (policy: RoutingPolicy) => void;
  clearRoutingLogs: () => void;
  toggleFavoriteModel: (modelId: string) => void;
  markProviderRateLimited: (provider: string, retryAfterMs?: number) => void;
  updateThreadSystemPrompt: (threadId: string, systemPrompt: string | null) => void;
  addPinnedContext: (
    threadId: string,
    item: { title: string; content: string }
  ) => void;
  updatePinnedContext: (
    threadId: string,
    itemId: string,
    patch: { title?: string; content?: string }
  ) => void;
  removePinnedContext: (threadId: string, itemId: string) => void;
  setModelParams: (patch: Partial<ModelInferenceParams>) => void;
  applyModelPreset: (preset: Exclude<ModelInferencePreset, 'custom'>) => void;
  deleteMessage: (threadId: string, messageId: string) => void;
  togglePinMessage: (threadId: string, messageId: string) => void;
  setMessageFeedback: (
    threadId: string,
    messageId: string,
    feedback: MessageFeedback | null
  ) => void;
  switchMessageBranch: (
    threadId: string,
    anchorId: string,
    targetIndex: number
  ) => void;
  pushPromptHistory: (prompt: string) => void;
  toggleCompareModel: (modelId: string) => void;
  setMode: (mode: ThreadMode) => void;
  toggleLeftRail: () => void;
  setLeftRailCollapsed: (collapsed: boolean) => void;
  setLeftRailWidthPx: (widthPx: number) => void;
  setMobileRailOpen: (open: boolean) => void;
  toggleCanvas: () => void;
  setCanvasOpen: (open: boolean) => void;
  toggleTavily: () => void;
  setTavilyEnabled: (enabled: boolean) => void;
  setActiveWorkspaceId: (workspaceId: string) => void;
  setActiveThreadId: (threadId: string | null) => void;
  setDraft: (threadKey: string, text: string) => void;
  clearDraft: (threadKey: string) => void;
  addSessionUsage: (
    tokens: number,
    costUsd: number,
    meta?: {
      modelId?: string;
      inputTokens?: number;
      outputTokens?: number;
      cachedTokens?: number;
      threadId?: string | null;
    }
  ) => void;
  resetSessionUsage: () => void;
  setBudgetCapUsd: (cap: number | null) => void;
  setDailyBudgetCapUsd: (cap: number | null) => void;
  setWorkspaceBudgetCapUsd: (workspaceId: string, cap: number | null) => void;
  setPrivacyMode: (enabled: boolean) => void;
  setDemoPreviewMode: (enabled: boolean) => void;
  setReducedMotionOverride: (enabled: boolean) => void;
  setStudioMode: (mode: 't2i' | 'i2v' | 'i2i') => void;
  clearAllWorkspaceData: () => void;
  markOnboardingCompleted: () => void;
  dismissSetupChecklist: () => void;
  startFeatureTour: (step?: number) => void;
  setTourOpen: (open: boolean) => void;
  setTourStep: (step: number) => void;
  completeFeatureTour: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  recordPaletteCommand: (id: string) => void;
  setAmbientMotion: (enabled: boolean) => void;

  // Hydration & CRUD
  hydrateFromServer: () => Promise<void>;
  hydrateThreadMessages: (threadId: string) => Promise<void>;
  refreshModelsAndProviders: () => Promise<void>;
  fetchLiveModels: (forceRefresh?: boolean) => Promise<void>;
  createWorkspace: (params: {
    name: string;
    icon?: string;
    color?: string;
    systemPrompt?: string | null;
  }) => Promise<WorkspaceItem | null>;
  updateWorkspace: (params: {
    id: string;
    name?: string;
    icon?: string;
    color?: string;
    systemPrompt?: string | null;
  }) => Promise<void>;
  deleteWorkspace: (workspaceId: string) => Promise<void>;
  renameThread: (threadId: string, title: string) => Promise<void>;
  togglePinThread: (threadId: string) => Promise<void>;
  moveThreadToWorkspace: (
    threadId: string,
    workspaceId: string
  ) => Promise<void>;
  duplicateThread: (threadId: string) => string | null;
  deleteThread: (threadId: string) => Promise<void>;
  restoreTrashedThread: (threadId: string) => void;
  permanentlyDeleteThread: (threadId: string) => Promise<void>;
  emptyTrash: () => void;
  addPromptPreset: (preset: Omit<PromptPresetItem, 'id'>) => PromptPresetItem;
  updatePromptPreset: (
    id: string,
    patch: Partial<Omit<PromptPresetItem, 'id'>>
  ) => void;
  duplicatePromptPreset: (id: string) => void;
  deletePromptPreset: (id: string) => void;
  reorderPromptPreset: (id: string, direction: 'up' | 'down') => void;

  openOrCreateArtifact: (params: {
    threadId?: string;
    title: string;
    artifactType: ArtifactType;
    language?: string | null;
    content?: string | null;
    mediaUrl?: string | null;
    promptNote?: string | null;
    files?: ArtifactFileEntry[];
  }) => string;
  setActiveArtifactId: (artifactId: string | null) => void;
  appendArtifactVersion: (
    artifactId: string,
    params: { content: string; promptNote?: string }
  ) => void;
  selectArtifactVersion: (artifactId: string, versionNumber: number) => void;
  restoreArtifactVersion: (artifactId: string, versionNumber: number) => void;
  setArtifactGoogleDocUrl: (artifactId: string, url: string) => void;
  setArtifactFiles: (
    artifactId: string,
    files: ArtifactFileEntry[],
    activeFilePath?: string
  ) => void;
  selectArtifactFile: (artifactId: string, path: string) => void;
  setCanvasSelectedSnippet: (snippet: string | null) => void;
  appendCanvasConsoleLog: (
    level: 'log' | 'warn' | 'error',
    message: string
  ) => void;
  clearCanvasConsoleLogs: () => void;
  upsertStudioItem: (task: StudioMediaItem) => void;
  toggleFavoriteStudioItem: (taskId: string) => void;
  cancelStudioJob: (taskId: string) => Promise<void>;
  reuseStudioSettings: (task: MediaGenerationTask) => void;
  consumeStudioReuseDraft: () => void;

  applyCompareLineup: (lineupId: string) => void;
  saveCompareLineup: (name: string, models?: string[]) => void;
  deleteCompareLineup: (lineupId: string) => void;
  toggleCompareBlind: (compareGroupId: string) => void;
  voteCompareWinner: (params: {
    compareGroupId: string;
    winnerModelId: string;
    models: string[];
    note?: string;
    promptPreview?: string;
  }) => void;
  judgeCompareGroup: (
    threadId: string,
    compareGroupId: string,
    criteria?: string
  ) => Promise<void>;
  retryCompareColumn: (
    threadId: string,
    compareGroupId: string,
    modelId: string
  ) => Promise<void>;
  continueWithCompareModel: (modelId: string, threadId?: string) => void;

  createThread: (params?: {
    id?: string;
    title?: string;
    modelId?: string;
  }) => string;
  switchModelWithHandoff: (
    nextModelId: string,
    threadIdOverride?: string
  ) => Promise<void>;
  compressThreadContextNow: (
    threadId: string,
    previousModelIdOverride?: string,
    nextModelIdOverride?: string
  ) => Promise<void>;
  sendChatMessage: (params: {
    threadId?: string | null;
    content: string;
    attachments?: AttachmentRef[];
    modelIdOverride?: string;
    branchAnchorId?: string;
    branchTargetRole?: 'user' | 'assistant';
    historyOverride?: Array<{
      role: 'user' | 'assistant' | 'system';
      content: string;
    }>;
  }) => Promise<string>;
  retryLastChatMessage: () => Promise<void>;
  editAndResendMessage: (
    threadId: string,
    userMessageId: string,
    newContent: string
  ) => Promise<void>;
  sendCompareMessage: (params: {
    threadId?: string | null;
    content: string;
    attachments?: AttachmentRef[];
  }) => Promise<string>;
  synthesizeCompareGroup: (
    threadId: string,
    compareGroupId: string
  ) => Promise<void>;
  stopStreaming: () => void;
  regenerateMessage: (
    threadId: string,
    assistantMessageId: string,
    targetModelId: string
  ) => Promise<void>;
  dismissFallbackNotice: () => void;
  dismissError: () => void;
}

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function ensureThreadInStore(
  get: () => WorkspaceState,
  set: (
    partial:
      | Partial<WorkspaceState>
      | ((state: WorkspaceState) => Partial<WorkspaceState>)
  ) => void,
  params: {
    threadId?: string | null;
    title: string;
    modelId: string;
    mode: ThreadMode;
  }
): string {
  const state = get();
  let resolvedThreadId = params.threadId ?? state.activeThreadId;
  const isExistingThread = Boolean(
    resolvedThreadId && state.threads.some((t) => t.id === resolvedThreadId)
  );

  const safeTitle = truncateOnWordBoundary(params.title, 56);
  if (!resolvedThreadId || resolvedThreadId === 'new') {
    resolvedThreadId = get().createThread({
      title: safeTitle,
      modelId: params.modelId,
    });
  } else if (!isExistingThread) {
    const now = new Date().toISOString();
    set((prev) => ({
      activeThreadId: resolvedThreadId,
      threads: [
        {
          id: resolvedThreadId!,
          workspaceId: prev.activeWorkspaceId,
          title: safeTitle,
          activeModel: params.modelId,
          mode: params.mode,
          isPinned: false,
          updatedAt: now,
        },
        ...prev.threads,
      ],
    }));
  } else {
    set((prev) => ({
      threads: prev.threads.map((t) =>
        t.id === resolvedThreadId
          ? {
              ...t,
              title: t.title === 'New Conversation' ? safeTitle : t.title,
              mode: params.mode,
              updatedAt: new Date().toISOString(),
            }
          : t
      ),
    }));
  }

  return resolvedThreadId;
}

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      activeModel: DEFAULT_MODEL_ID,
      orchestratorModel: DEFAULT_ORCHESTRATOR_MODEL_ID,
      compareModels: [...DEFAULT_COMPARE_MODELS],
      mode: 'chat',
      isLeftRailCollapsed: false,
      isMobileRailOpen: false,
      isCanvasOpen: false,
      tavilyEnabled: false,
      activeWorkspaceId: 'ws-general',
      workspaces: DEFAULT_WORKSPACES,
      activeThreadId: null,
      drafts: {},
      sessionTokens: 0,
      sessionInputTokens: 0,
      sessionOutputTokens: 0,
      sessionCachedTokens: 0,
      sessionCostUsd: 0,
      sessionUsageByModel: {},
      usageEvents: [],
      budgetCapUsd: null,
      dailyBudgetCapUsd: null,
      workspaceBudgetCaps: {},
      hasCompletedOnboarding: false,
      setupChecklistDismissed: false,
      isTourOpen: false,
      tourStep: 0,
      isCommandPaletteOpen: false,
      isShortcutsModalOpen: false,
      recentPaletteIds: [],
      leftRailWidthPx: 264,
      privacyMode: false,
      demoPreviewMode: false,
      reducedMotionOverride: false,
      trashedThreads: [],
      promptPresets: DEFAULT_PROMPT_PRESETS,

      ambientMotion: true,
      studioMode: 't2i',
      connectedProviders: [],
      customProviders: [],
      customModels: [],
      liveFetchedModels: [],
      providerStatuses: {},
      liveModelsFetchedAt: null,
      liveModelsCacheHit: false,

      threads: [],
      messagesByThread: {},
      branchesByThread: {},
      handoffByThread: {},
      pinnedContextByThread: {},
      modelParams: DEFAULT_MODEL_PARAMS,
      favoriteModels: ['gemini-4-hydrogen', 'gemini-3.5-flash'],
      recentModels: [],
      rateLimitedUntilByProvider: {},
      promptHistory: [],
      streamingThreadId: null,
      synthesizingGroupId: null,
      lastFallbackNotice: null,
      lastErrorMessage: null,
      lastErrorRawDetails: null,
      lastRetryPayload: null,
      activeAbortController: null,

      artifactsById: {},
      activeArtifactId: null,
      canvasSelectedSnippet: null,
      canvasConsoleLogs: [],
      studioItems: [],
      studioReuseDraft: null,

      routingPolicy: 'best_quality',
      routingLogs: [],
      savedCompareLineups: DEFAULT_COMPARE_LINEUPS,
      compareVotes: {},
      compareBlindByGroup: {},
      compareJudgeByGroup: {},

      setRoutingPolicy: (policy) => {
        set({ routingPolicy: policy });
        persistProfilePrefsToServer({ routingPolicy: policy });
        broadcastPrefsChange({ routingPolicy: policy });
      },

      clearRoutingLogs: () => set({ routingLogs: [] }),

      setActiveModel: (modelId) => {
        const normalized = resolveActiveModelId(modelId);
        set((state) => ({
          activeModel: normalized,
          recentModels:
            normalized === 'auto'
              ? state.recentModels
              : [
                  normalized,
                  ...(state.recentModels ?? []).filter((id) => id !== normalized),
                ].slice(0, 4),
        }));
      },

      toggleFavoriteModel: (modelId) => {
        const normalized = resolveActiveModelId(modelId);
        set((state) => {
          const favs = state.favoriteModels ?? [];
          const exists = favs.includes(normalized);
          return {
            favoriteModels: exists
              ? favs.filter((id) => id !== normalized)
              : [normalized, ...favs],
          };
        });
      },

      markProviderRateLimited: (provider, retryAfterMs = 45_000) => {
        set((state) => ({
          rateLimitedUntilByProvider: {
            ...(state.rateLimitedUntilByProvider ?? {}),
            [provider]: Date.now() + retryAfterMs,
          },
        }));
      },

      updateThreadSystemPrompt: (threadId, systemPrompt) => {
        const normalizedPrompt = systemPrompt?.trim() || null;
        set((state) => ({
          threads: state.threads.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  systemPrompt: normalizedPrompt,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
        }));
        if (
          threadId &&
          threadId !== 'new' &&
          !get().privacyMode &&
          typeof fetch === 'function'
        ) {
          void fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: threadId,
              systemPrompt: normalizedPrompt,
            }),
          }).catch(() => {});
        }
      },

      addPinnedContext: (threadId, item) => {
        const title = item.title.trim() || 'Pinned Snippet';
        const content = item.content.trim();
        if (!content) return;
        const entry: PinnedContextItem = {
          id: generateClientUuid(),
          title,
          content,
          createdAt: new Date().toISOString(),
        };
        let nextPins: PinnedContextItem[] = [];
        set((state) => {
          const prev = state.pinnedContextByThread?.[threadId] ?? [];
          nextPins = [...prev, entry];
          return {
            pinnedContextByThread: {
              ...(state.pinnedContextByThread ?? {}),
              [threadId]: nextPins,
            },
          };
        });
        if (
          threadId &&
          threadId !== 'new' &&
          !get().privacyMode &&
          typeof fetch === 'function'
        ) {
          void fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: threadId, pinnedContext: nextPins }),
          }).catch(() => {});
        }
      },

      updatePinnedContext: (threadId, itemId, patch) => {
        let nextPins: PinnedContextItem[] = [];
        set((state) => {
          const prev = state.pinnedContextByThread?.[threadId] ?? [];
          nextPins = prev.map((item) =>
            item.id === itemId
              ? {
                  ...item,
                  title: patch.title !== undefined ? patch.title : item.title,
                  content:
                    patch.content !== undefined ? patch.content : item.content,
                }
              : item
          );
          return {
            pinnedContextByThread: {
              ...(state.pinnedContextByThread ?? {}),
              [threadId]: nextPins,
            },
          };
        });
        if (
          threadId &&
          threadId !== 'new' &&
          !get().privacyMode &&
          typeof fetch === 'function'
        ) {
          void fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: threadId, pinnedContext: nextPins }),
          }).catch(() => {});
        }
      },

      removePinnedContext: (threadId, itemId) => {
        let nextPins: PinnedContextItem[] = [];
        set((state) => {
          const prev = state.pinnedContextByThread?.[threadId] ?? [];
          nextPins = prev.filter((item) => item.id !== itemId);
          return {
            pinnedContextByThread: {
              ...(state.pinnedContextByThread ?? {}),
              [threadId]: nextPins,
            },
          };
        });
        if (
          threadId &&
          threadId !== 'new' &&
          !get().privacyMode &&
          typeof fetch === 'function'
        ) {
          void fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: threadId, pinnedContext: nextPins }),
          }).catch(() => {});
        }
      },

      setModelParams: (patch) => {
        set((state) => ({
          modelParams: {
            ...(state.modelParams ?? DEFAULT_MODEL_PARAMS),
            ...patch,
            preset: patch.preset ?? 'custom',
          },
        }));
      },

      applyModelPreset: (preset) => {
        const values = MODEL_PARAM_PRESETS[preset];
        set({
          modelParams: {
            ...values,
            preset,
          },
        });
      },

      deleteMessage: (threadId, messageId) => {
        set((state) => ({
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: (state.messagesByThread[threadId] ?? []).filter(
              (m) => m.id !== messageId
            ),
          },
        }));
        if (typeof fetch === 'function') {
          void fetch(`/api/messages?id=${encodeURIComponent(messageId)}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
      },

      togglePinMessage: (threadId, messageId) => {
        set((state) => ({
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: (state.messagesByThread[threadId] ?? []).map((m) =>
              m.id === messageId ? { ...m, isPinned: !m.isPinned } : m
            ),
          },
        }));
      },

      setMessageFeedback: (threadId, messageId, feedback) => {
        set((state) => ({
          messagesByThread: {
            ...state.messagesByThread,
            [threadId]: (state.messagesByThread[threadId] ?? []).map((m) =>
              m.id === messageId ? { ...m, feedback } : m
            ),
          },
        }));
        if (typeof fetch === 'function') {
          void fetch('/api/messages', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messageId,
              feedbackRating: feedback
                ? feedback.rating === 'up'
                  ? 1
                  : -1
                : null,
              feedbackReason: feedback?.reason ?? null,
            }),
          }).catch(() => {});
        }
      },

      pushPromptHistory: (prompt) => {
        const clean = prompt.trim();
        if (!clean) return;
        set((state) => {
          const prev = state.promptHistory ?? [];
          if (prev[prev.length - 1] === clean) return state;
          return {
            promptHistory: [...prev, clean].slice(-50),
          };
        });
      },

      switchMessageBranch: (threadId, anchorId, targetIndex) => {
        set((state) => {
          const threadBranches = state.branchesByThread?.[threadId] ?? {};
          const record = threadBranches[anchorId];
          if (!record || targetIndex < 0 || targetIndex >= record.branches.length) {
            return state;
          }
          const currentMessages = state.messagesByThread[threadId] ?? [];
          const anchorIdx = currentMessages.findIndex(
            (m) => m.id === anchorId || m.branchAnchorId === anchorId
          );
          if (anchorIdx === -1) return state;

          const updatedBranches = [...record.branches];
          updatedBranches[record.activeIndex] = currentMessages.slice(anchorIdx);
          const nextSlice = updatedBranches[targetIndex] ?? [];

          return {
            messagesByThread: {
              ...state.messagesByThread,
              [threadId]: [...currentMessages.slice(0, anchorIdx), ...nextSlice],
            },
            branchesByThread: {
              ...(state.branchesByThread ?? {}),
              [threadId]: {
                ...threadBranches,
                [anchorId]: {
                  anchorId,
                  branches: updatedBranches,
                  activeIndex: targetIndex,
                },
              },
            },
          };
        });
      },

      setOrchestratorModel: (modelId) => {
        const normalized = resolveActiveModelId(modelId);
        set({ orchestratorModel: normalized });
        if (typeof fetch === 'function') {
          void fetch('/api/profile', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ orchestratorModel: normalized }),
          }).catch(() => {});
        }
      },

      toggleCompareModel: (modelId) =>
        set((state) => {
          const normalized = resolveActiveModelId(modelId);
          const current = state.compareModels.map(resolveActiveModelId);
          const exists = current.includes(normalized);
          if (exists) {
            if (current.length <= 2) return state;
            return {
              compareModels: current.filter((id) => id !== normalized),
            };
          }
          if (current.length >= 4) {
            return state;
          }
          return {
            compareModels: [...current, normalized],
          };
        }),

      applyCompareLineup: (lineupId) =>
        set((state) => {
          const found = (state.savedCompareLineups ?? []).find(
            (l) => l.id === lineupId
          );
          if (!found || found.models.length < 2) return state;
          return {
            compareModels: found.models.slice(0, 4).map(resolveActiveModelId),
          };
        }),

      saveCompareLineup: (name, modelsOverride) => {
        const cleanName = name.trim();
        if (!cleanName) return;
        const models = (modelsOverride ?? get().compareModels)
          .slice(0, 4)
          .map(resolveActiveModelId);
        if (models.length < 2) return;
        const entry: SavedCompareLineup = {
          id: `lineup-${generateClientUuid()}`,
          name: cleanName,
          models,
          isPreset: false,
        };
        set((state) => ({
          savedCompareLineups: [
            ...(state.savedCompareLineups ?? DEFAULT_COMPARE_LINEUPS).filter(
              (l) => l.name.toLowerCase() !== cleanName.toLowerCase()
            ),
            entry,
          ],
        }));
      },

      deleteCompareLineup: (lineupId) =>
        set((state) => ({
          savedCompareLineups: (state.savedCompareLineups ?? []).filter(
            (l) => l.id !== lineupId || l.isPreset
          ),
        })),

      toggleCompareBlind: (compareGroupId) =>
        set((state) => ({
          compareBlindByGroup: {
            ...(state.compareBlindByGroup ?? {}),
            [compareGroupId]: !(state.compareBlindByGroup?.[compareGroupId] ?? false),
          },
        })),

      voteCompareWinner: ({
        compareGroupId,
        winnerModelId,
        models,
        note,
        promptPreview,
      }) => {
        const cleanNote = note?.trim() || undefined;
        const threadId = get().activeThreadId;
        const wasBlind = Boolean(get().compareBlindByGroup?.[compareGroupId]);
        set((state) => ({
          compareVotes: {
            ...(state.compareVotes ?? {}),
            [compareGroupId]: {
              compareGroupId,
              winnerModelId,
              models,
              note: cleanNote,
              promptPreview,
              votedAt: new Date().toISOString(),
            },
          },
          compareBlindByGroup: {
            ...(state.compareBlindByGroup ?? {}),
            [compareGroupId]: false,
          },
        }));
        if (typeof fetch === 'function') {
          void fetch('/api/compare/eval', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              compareGroupId,
              blindMode: wasBlind,
              winnerModel: winnerModelId,
              notes: cleanNote ?? null,
              models,
            }),
          }).catch(() => {});
        }
      },

      setMode: (mode) => set({ mode }),

      toggleLeftRail: () =>
        set((state) => ({ isLeftRailCollapsed: !state.isLeftRailCollapsed })),

      setLeftRailCollapsed: (collapsed) =>
        set({ isLeftRailCollapsed: collapsed }),

      setLeftRailWidthPx: (widthPx) =>
        set({ leftRailWidthPx: Math.min(420, Math.max(220, Math.round(widthPx))) }),

      setMobileRailOpen: (open) => set({ isMobileRailOpen: open }),

      toggleCanvas: () =>
        set((state) => ({ isCanvasOpen: !state.isCanvasOpen })),

      setCanvasOpen: (open) => set({ isCanvasOpen: open }),

      toggleTavily: () =>
        set((state) => ({ tavilyEnabled: !state.tavilyEnabled })),

      setTavilyEnabled: (enabled) => set({ tavilyEnabled: enabled }),

      setActiveWorkspaceId: (workspaceId) =>
        set({ activeWorkspaceId: workspaceId }),

      setActiveThreadId: (threadId) => set({ activeThreadId: threadId }),

      setDraft: (threadKey, text) =>
        set((state) => ({
          drafts: {
            ...state.drafts,
            [threadKey]: text,
          },
        })),

      clearDraft: (threadKey) =>
        set((state) => {
          const nextDrafts = { ...state.drafts };
          delete nextDrafts[threadKey];
          return { drafts: nextDrafts };
        }),

      addSessionUsage: (tokens, costUsd, meta) =>
        set((state) => {
          const inputTokens = meta?.inputTokens ?? Math.round(tokens * 0.4);
          const outputTokens =
            meta?.outputTokens ?? Math.max(0, tokens - inputTokens);
          const cachedTokens = meta?.cachedTokens ?? 0;
          const modelId = meta?.modelId;
          const prevModel = modelId
            ? state.sessionUsageByModel[modelId] ?? {
                modelId,
                inputTokens: 0,
                outputTokens: 0,
                cachedTokens: 0,
                costUsd: 0,
              }
            : null;
          const nextUsageEvent: UsageEventRecord | null =
            modelId && tokens > 0
              ? {
                  id: generateClientUuid(),
                  threadId: meta?.threadId ?? state.activeThreadId ?? null,
                  modelId,
                  inputTokens,
                  outputTokens,
                  cachedTokens,
                  costUsd,
                  createdAt: new Date().toISOString(),
                }
              : null;

          return {
            sessionTokens: state.sessionTokens + tokens,
            sessionInputTokens: state.sessionInputTokens + inputTokens,
            sessionOutputTokens: state.sessionOutputTokens + outputTokens,
            sessionCachedTokens: (state.sessionCachedTokens ?? 0) + cachedTokens,
            sessionCostUsd: Number((state.sessionCostUsd + costUsd).toFixed(6)),
            sessionUsageByModel:
              modelId && prevModel
                ? {
                    ...state.sessionUsageByModel,
                    [modelId]: {
                      modelId,
                      inputTokens: prevModel.inputTokens + inputTokens,
                      outputTokens: prevModel.outputTokens + outputTokens,
                      cachedTokens:
                        (prevModel.cachedTokens ?? 0) + cachedTokens,
                      costUsd: Number((prevModel.costUsd + costUsd).toFixed(6)),
                    },
                  }
                : state.sessionUsageByModel,
            usageEvents: nextUsageEvent
              ? [nextUsageEvent, ...(state.usageEvents ?? [])].slice(0, 200)
              : state.usageEvents ?? [],
          };
        }),

      resetSessionUsage: () =>
        set({
          sessionTokens: 0,
          sessionInputTokens: 0,
          sessionOutputTokens: 0,
          sessionCachedTokens: 0,
          sessionCostUsd: 0,
          sessionUsageByModel: {},
        }),

      setBudgetCapUsd: (cap) => {
        const normalized =
          typeof cap === 'number' && Number.isFinite(cap) && cap > 0
            ? Number(cap.toFixed(2))
            : null;
        set({ budgetCapUsd: normalized });
        persistProfilePrefsToServer({ budgetCapUsd: normalized });
        broadcastPrefsChange({ budgetCapUsd: normalized });
      },

      setDailyBudgetCapUsd: (cap) => {
        const normalized =
          typeof cap === 'number' && Number.isFinite(cap) && cap > 0
            ? Number(cap.toFixed(2))
            : null;
        set({ dailyBudgetCapUsd: normalized });
        persistProfilePrefsToServer({ dailyBudgetCapUsd: normalized });
        broadcastPrefsChange({ dailyBudgetCapUsd: normalized });
      },

      setWorkspaceBudgetCapUsd: (workspaceId, cap) =>
        set((state) => {
          const next = { ...(state.workspaceBudgetCaps ?? {}) };
          if (typeof cap === 'number' && Number.isFinite(cap) && cap > 0) {
            next[workspaceId] = Number(cap.toFixed(2));
          } else {
            delete next[workspaceId];
          }
          return { workspaceBudgetCaps: next };
        }),

      setPrivacyMode: (enabled) => {
        set({ privacyMode: enabled });
        persistProfilePrefsToServer({ privacyMode: enabled });
        broadcastPrefsChange({ privacyMode: enabled });
        if (enabled) {
          toast.info('Privacy Mode active — new chats stay ephemeral in memory.');
        }
      },

      setDemoPreviewMode: (enabled) => set({ demoPreviewMode: enabled }),

      setReducedMotionOverride: (enabled) => {
        set({ reducedMotionOverride: enabled });
        persistProfilePrefsToServer({ reducedMotionOverride: enabled });
        broadcastPrefsChange({ reducedMotionOverride: enabled });
      },

      setStudioMode: (studioMode) => set({ studioMode }),

      clearAllWorkspaceData: () => {
        set({
          threads: [],
          trashedThreads: [],
          messagesByThread: {},
          branchesByThread: {},
          handoffByThread: {},
          pinnedContextByThread: {},
          artifactsById: {},
          activeArtifactId: null,
          studioItems: [],
          routingLogs: [],
          usageEvents: [],
          sessionTokens: 0,
          sessionInputTokens: 0,
          sessionOutputTokens: 0,
          sessionCachedTokens: 0,
          sessionCostUsd: 0,
          sessionUsageByModel: {},
          compareVotes: {},
          compareBlindByGroup: {},
          compareJudgeByGroup: {},
          drafts: {},
          promptHistory: [],
          activeThreadId: null,
        });
        if (
          clerkSessionSignedIn &&
          typeof window !== 'undefined' &&
          typeof fetch === 'function'
        ) {
          void fetch('/api/profile', { method: 'DELETE' }).catch(() => {});
        }
        toast.success('All workspace data cleared.');
      },

      markOnboardingCompleted: () =>
        set({ hasCompletedOnboarding: true, isTourOpen: false }),

      dismissSetupChecklist: () => set({ setupChecklistDismissed: true }),

      startFeatureTour: (step = 0) =>
        set({ isTourOpen: true, tourStep: step }),

      setTourOpen: (open) => set({ isTourOpen: open }),

      setTourStep: (step) => set({ tourStep: step }),

      completeFeatureTour: () => {
        set({
          hasCompletedOnboarding: true,
          isTourOpen: false,
          tourStep: 0,
        });
        persistProfilePrefsToServer({ onboardingCompleted: true });
        broadcastPrefsChange({ onboardingCompleted: true });
      },

      setCommandPaletteOpen: (open) => set({ isCommandPaletteOpen: open }),

      setShortcutsModalOpen: (open) => set({ isShortcutsModalOpen: open }),

      recordPaletteCommand: (id) =>
        set((state) => ({
          recentPaletteIds: [
            id,
            ...(state.recentPaletteIds ?? []).filter((x) => x !== id),
          ].slice(0, 8),
        })),

      setAmbientMotion: (enabled) => {
        set({ ambientMotion: enabled });
        persistProfilePrefsToServer({ ambientMotion: enabled });
        broadcastPrefsChange({ ambientMotion: enabled });
      },

      refreshModelsAndProviders: async () => {
        if (!clerkSessionSignedIn) return;
        try {
          const res = await fetch('/api/models');
          if (!res.ok) return;
          const data = (await res.json()) as {
            connectedProviders?: string[];
            customProviders?: CustomProviderItem[];
            customModels?: CustomModelItem[];
          };
          set({
            connectedProviders: data.connectedProviders ?? [],
            customProviders: data.customProviders ?? [],
            customModels: data.customModels ?? [],
          });
        } catch {
          // Safe fallback in offline or unauthenticated sessions
        }
      },

      fetchLiveModels: async (forceRefresh = false) => {
        if (!clerkSessionSignedIn && !forceRefresh) return;
        try {
          const res = await fetch(
            forceRefresh ? '/api/models/live?refresh=1' : '/api/models/live'
          );
          if (!res.ok) return;
          const data = (await res.json()) as {
            models?: LiveFetchedModel[];
            providerStatuses?: Record<string, ProviderStatusSummary>;
            fetchedAt?: string;
            cacheHit?: boolean;
          };
          set({
            liveFetchedModels: data.models ?? [],
            providerStatuses: data.providerStatuses ?? {},
            liveModelsFetchedAt: data.fetchedAt ?? new Date().toISOString(),
            liveModelsCacheHit: Boolean(data.cacheHit),
          });
        } catch {
          // Non-fatal
        }
      },

      hydrateFromServer: async () => {
        if (!clerkSessionSignedIn) return;
        try {
          const [
            wsRes,
            modelsRes,
            threadsRes,
            profileRes,
            routingRes,
            evalsRes,
            presetsRes,
            studioJobsRes,
          ] = await Promise.all([
            fetch('/api/workspaces').catch(() => null),
            fetch('/api/models').catch(() => null),
            fetch('/api/threads').catch(() => null),
            fetch('/api/profile').catch(() => null),
            fetch('/api/routing-logs').catch(() => null),
            fetch('/api/compare/eval').catch(() => null),
            fetch('/api/presets').catch(() => null),
            fetch('/api/studio/jobs').catch(() => null),
          ]);

          if (profileRes?.ok) {
            const pData = (await profileRes.json()) as {
              orchestratorModel?: string;
              privacyMode?: boolean;
              routingPolicy?: RoutingPolicy;
              budgetCapUsd?: number | null;
              dailyBudgetCapUsd?: number | null;
              onboardingCompleted?: boolean;
              ambientMotion?: boolean;
              reducedMotionOverride?: boolean;
            };
            set((prev) => ({
              orchestratorModel: pData.orchestratorModel
                ? resolveActiveModelId(pData.orchestratorModel)
                : prev.orchestratorModel,
              privacyMode:
                typeof pData.privacyMode === 'boolean'
                  ? pData.privacyMode
                  : prev.privacyMode,
              routingPolicy: pData.routingPolicy ?? prev.routingPolicy,
              budgetCapUsd:
                pData.budgetCapUsd !== undefined
                  ? pData.budgetCapUsd
                  : prev.budgetCapUsd,
              dailyBudgetCapUsd:
                pData.dailyBudgetCapUsd !== undefined
                  ? pData.dailyBudgetCapUsd
                  : prev.dailyBudgetCapUsd,
              hasCompletedOnboarding:
                typeof pData.onboardingCompleted === 'boolean'
                  ? pData.onboardingCompleted || prev.hasCompletedOnboarding
                  : prev.hasCompletedOnboarding,
              ambientMotion:
                typeof pData.ambientMotion === 'boolean'
                  ? pData.ambientMotion
                  : prev.ambientMotion,
              reducedMotionOverride:
                typeof pData.reducedMotionOverride === 'boolean'
                  ? pData.reducedMotionOverride
                  : prev.reducedMotionOverride,
            }));
          }

          if (wsRes?.ok) {
            const wsData = (await wsRes.json()) as {
              workspaces?: WorkspaceItem[];
            };
            if (wsData.workspaces && wsData.workspaces.length > 0) {
              set((prev) => ({
                workspaces: wsData.workspaces!,
                activeWorkspaceId: wsData.workspaces!.some(
                  (w) => w.id === prev.activeWorkspaceId
                )
                  ? prev.activeWorkspaceId
                  : wsData.workspaces![0].id,
              }));
            }
          }

          if (modelsRes?.ok) {
            const mData = (await modelsRes.json()) as {
              connectedProviders?: string[];
              customProviders?: CustomProviderItem[];
              customModels?: CustomModelItem[];
            };
            set({
              connectedProviders: mData.connectedProviders ?? [],
              customProviders: mData.customProviders ?? [],
              customModels: mData.customModels ?? [],
            });
          }

          if (threadsRes?.ok) {
            const tData = (await threadsRes.json()) as {
              threads?: Array<{
                id: string;
                workspace_id: string | null;
                title: string;
                active_model: string;
                mode: ThreadMode;
                is_pinned: boolean;
                updated_at: string;
              }>;
            };
            if (tData.threads && tData.threads.length > 0) {
              set((prev) => {
                const map = new Map<string, WorkspaceThread>();
                for (const local of prev.threads) {
                  map.set(local.id, local);
                }
                for (const remote of tData.threads!) {
                  const existing = map.get(remote.id);
                  if (!existing) {
                    map.set(remote.id, {
                      id: remote.id,
                      workspaceId:
                        remote.workspace_id ?? prev.activeWorkspaceId,
                      title: remote.title,
                      activeModel: remote.active_model,
                      mode: remote.mode,
                      isPinned: remote.is_pinned,
                      updatedAt: remote.updated_at,
                    });
                  } else if (
                    remote.updated_at >= existing.updatedAt ||
                    existing.title === 'New Conversation'
                  ) {
                    map.set(remote.id, {
                      ...existing,
                      workspaceId:
                        remote.workspace_id ?? existing.workspaceId,
                      title: remote.title || existing.title,
                      activeModel: remote.active_model || existing.activeModel,
                      mode: remote.mode || existing.mode,
                      isPinned: remote.is_pinned,
                      updatedAt: remote.updated_at,
                    });
                  }
                }
                return { threads: Array.from(map.values()) };
              });
            }
          }

          if (routingRes?.ok) {
            const rData = (await routingRes.json()) as {
              logs?: RoutingLogEntry[];
            };
            if (Array.isArray(rData.logs) && rData.logs.length > 0) {
              set((prev) => {
                const seen = new Set((prev.routingLogs ?? []).map((l) => l.id));
                const merged = [...(prev.routingLogs ?? [])];
                for (const row of rData.logs!) {
                  if (!seen.has(row.id)) merged.push(row);
                }
                return { routingLogs: merged.slice(0, 80) };
              });
            }
          }

          if (evalsRes?.ok) {
            const eData = (await evalsRes.json()) as {
              evals?: Array<{
                compare_group_id: string | null;
                winner_model: string | null;
                models?: string[];
                notes: string | null;
                created_at: string;
              }>;
            };
            if (Array.isArray(eData.evals) && eData.evals.length > 0) {
              set((prev) => {
                const nextVotes = { ...(prev.compareVotes ?? {}) };
                for (const ev of eData.evals!) {
                  if (ev.compare_group_id && ev.winner_model && !nextVotes[ev.compare_group_id]) {
                    nextVotes[ev.compare_group_id] = {
                      compareGroupId: ev.compare_group_id,
                      winnerModelId: ev.winner_model,
                      models: Array.isArray(ev.models) ? ev.models : [ev.winner_model],
                      note: ev.notes ?? undefined,
                      votedAt: ev.created_at,
                    };
                  }
                }
                return { compareVotes: nextVotes };
              });
            }
          }

          if (presetsRes?.ok) {
            const prData = (await presetsRes.json()) as {
              presets?: Array<{
                id: string;
                title: string;
                command?: string;
                slash_command?: string;
                prompt?: string;
                prompt_template?: string;
                mode?: string;
              }>;
            };
            if (Array.isArray(prData.presets) && prData.presets.length > 0) {
              set({
                promptPresets: prData.presets.map((p) => ({
                  id: p.id,
                  title: p.title,
                  command: p.command ?? p.slash_command ?? '/preset',
                  prompt: p.prompt ?? p.prompt_template ?? '',
                  mode: p.mode === 'compare' ? 'compare' : 'chat',
                })),
              });
            }
          }

          if (studioJobsRes?.ok) {
            const sjData = (await studioJobsRes.json()) as {
              jobs?: Array<{
                id: string;
                mode: 't2i' | 'i2v' | 'i2i';
                prompt: string;
                settings: Record<string, unknown> | null;
                status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
                progress: number;
                result_url: string | null;
                is_favorite?: boolean;
                error_message: string | null;
                created_at: string;
              }>;
            };
            if (Array.isArray(sjData.jobs) && sjData.jobs.length > 0) {
              set((prev) => {
                const byId = new Map(prev.studioItems.map((i) => [i.taskId, i]));
                for (const job of sjData.jobs!) {
                  const cfg = (job.settings ?? {}) as Record<string, unknown>;
                  const mappedStatus =
                    job.status === 'done'
                      ? 'succeed'
                      : job.status === 'running'
                        ? 'processing'
                        : job.status === 'queued'
                          ? 'submitted'
                          : job.status;
                  const item: StudioMediaItem = {
                    taskId: job.id,
                    mediaType:
                      cfg.mediaType === 'video' || job.mode === 'i2v'
                        ? 'video'
                        : 'image',
                    prompt: job.prompt,
                    aspectRatio:
                      typeof cfg.aspectRatio === 'string'
                        ? cfg.aspectRatio
                        : '16:9',
                    status: mappedStatus,
                    progress: job.progress,
                    etaSeconds:
                      typeof cfg.etaSeconds === 'number' ? cfg.etaSeconds : 0,
                    mediaUrl: job.result_url ?? byId.get(job.id)?.mediaUrl,
                    mediaUrls: Array.isArray(cfg.mediaUrls)
                      ? (cfg.mediaUrls as string[])
                      : job.result_url
                        ? [job.result_url]
                        : undefined,
                    source: cfg.source === 'live' ? 'live' : 'mock',
                    createdAt: job.created_at,
                    error: job.error_message ?? undefined,
                    isFavorite:
                      byId.get(job.id)?.isFavorite ??
                      Boolean(job.is_favorite),
                  };
                  byId.set(job.id, item);
                }
                return { studioItems: Array.from(byId.values()) };
              });
            }
          }
        } catch {
          // Hydration errors never crash UI
        }
      },

      hydrateThreadMessages: async (threadId) => {
        if (
          !threadId ||
          threadId === 'new' ||
          typeof fetch !== 'function' ||
          get().streamingThreadId === threadId
        ) {
          return;
        }
        try {
          const [msgRes, artRes] = await Promise.all([
            fetch(`/api/messages?threadId=${encodeURIComponent(threadId)}`),
            fetch(
              `/api/artifacts?threadId=${encodeURIComponent(threadId)}`
            ).catch(() => null),
          ]);
          if (artRes?.ok) {
            const artData = (await artRes.json().catch(() => ({}))) as {
              artifacts?: UnifiedArtifact[];
            };
            if (Array.isArray(artData.artifacts) && artData.artifacts.length > 0) {
              set((prev) => {
                const nextArtifacts = { ...prev.artifactsById };
                for (const remoteArt of artData.artifacts!) {
                  const localArt = nextArtifacts[remoteArt.id];
                  if (
                    !localArt ||
                    remoteArt.currentVersion >= localArt.currentVersion
                  ) {
                    nextArtifacts[remoteArt.id] = remoteArt;
                  }
                }
                return { artifactsById: nextArtifacts };
              });
            }
          }
          if (!msgRes.ok) return;
          if (get().streamingThreadId === threadId) return;
          const data = (await msgRes.json()) as { messages?: UnifiedMessage[] };
          const remote = data.messages ?? [];
          if (remote.length === 0) return;

          set((prev) => {
            if (prev.streamingThreadId === threadId) return prev;
            const local = prev.messagesByThread[threadId] ?? [];
            const localById = new Map(local.map((m) => [m.id, m]));
            const merged = remote.map((rm, idx) => {
              const existing = localById.get(rm.id) ??
                (local[idx]?.role === rm.role ? local[idx] : undefined);
              if (
                existing &&
                (existing.content.length > rm.content.length ||
                  (existing.status === 'complete' && rm.status === 'streaming'))
              ) {
                return existing;
              }
              return rm;
            });
            if (local.length === 0 || remote.length >= local.length) {
              return {
                messagesByThread: {
                  ...prev.messagesByThread,
                  [threadId]: merged,
                },
              };
            }
            return prev;
          });
        } catch {
          // Non-fatal recovery fallback
        }
      },

      createWorkspace: async (params) => {
        const cleanName = params.name.trim();
        if (!cleanName) return null;

        const prevWorkspaces = get().workspaces;
        const prevActiveId = get().activeWorkspaceId;
        const optimisticId = `ws-${generateClientUuid().slice(0, 8)}`;
        const optimisticWs: WorkspaceItem = {
          id: optimisticId,
          name: cleanName,
          icon: params.icon ?? 'folder',
          color: params.color ?? '#E04422',
          systemPrompt: params.systemPrompt ?? null,
          sortOrder: prevWorkspaces.length,
        };

        // Optimistic 0ms state update
        set((prev) => ({
          workspaces: [...prev.workspaces, optimisticWs],
          activeWorkspaceId: optimisticId,
        }));

        try {
          const res = await fetch('/api/workspaces', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(params),
          });
          if (!res.ok) {
            set({
              workspaces: prevWorkspaces,
              activeWorkspaceId: prevActiveId,
            });
            toast.error('Failed to save workspace');
            return null;
          }
          const data = (await res.json()) as { workspace?: WorkspaceItem };
          if (data.workspace) {
            const savedWs = data.workspace;
            set((prev) => ({
              workspaces: prev.workspaces.map((ws) =>
                ws.id === optimisticId ? savedWs : ws
              ),
              activeWorkspaceId:
                prev.activeWorkspaceId === optimisticId
                  ? savedWs.id
                  : prev.activeWorkspaceId,
              threads: prev.threads.map((t) =>
                t.workspaceId === optimisticId
                  ? { ...t, workspaceId: savedWs.id }
                  : t
              ),
            }));
            toast.success(`Workspace "${savedWs.name}" created`);
            return savedWs;
          }
        } catch {
          // Local/offline fallback preserves optimistic workspace
        }

        return optimisticWs;
      },

      updateWorkspace: async (params) => {
        const prevWorkspaces = get().workspaces;
        set((prev) => ({
          workspaces: prev.workspaces.map((ws) =>
            ws.id === params.id
              ? {
                  ...ws,
                  name: params.name ?? ws.name,
                  icon: params.icon ?? ws.icon,
                  color: params.color ?? ws.color,
                  systemPrompt:
                    params.systemPrompt !== undefined
                      ? params.systemPrompt
                      : ws.systemPrompt,
                }
              : ws
          ),
        }));

        void fetch('/api/workspaces', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
        })
          .then((res) => {
            if (!res.ok) {
              set({ workspaces: prevWorkspaces });
              toast.error('Failed to update workspace');
            }
          })
          .catch(() => {});
      },

      deleteWorkspace: async (workspaceId) => {
        const prevWorkspaces = get().workspaces;
        const prevActiveId = get().activeWorkspaceId;
        const prevThreads = get().threads;
        const remaining = prevWorkspaces.filter((w) => w.id !== workspaceId);
        if (remaining.length === 0) {
          toast.error('At least one workspace must remain.');
          return;
        }
        const fallbackWsId = remaining[0].id;
        set((prev) => ({
          workspaces: remaining,
          activeWorkspaceId:
            prev.activeWorkspaceId === workspaceId
              ? fallbackWsId
              : prev.activeWorkspaceId,
          threads: prev.threads.map((t) =>
            t.workspaceId === workspaceId
              ? { ...t, workspaceId: fallbackWsId }
              : t
          ),
        }));
        toast.success('Workspace removed');

        void fetch(`/api/workspaces?id=${encodeURIComponent(workspaceId)}`, {
          method: 'DELETE',
        })
          .then((res) => {
            if (!res.ok) {
              set({
                workspaces: prevWorkspaces,
                activeWorkspaceId: prevActiveId,
                threads: prevThreads,
              });
              toast.error('Failed to remove workspace');
            }
          })
          .catch(() => {});
      },

      renameThread: async (threadId, title) => {
        const cleanTitle = title.trim();
        if (!cleanTitle) return;
        const prevThreads = get().threads;
        set((prev) => ({
          threads: prev.threads.map((t) =>
            t.id === threadId
              ? { ...t, title: cleanTitle, updatedAt: new Date().toISOString() }
              : t
          ),
        }));
        void fetch('/api/threads', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: threadId, title: cleanTitle }),
        })
          .then((res) => {
            if (!res.ok) {
              set({ threads: prevThreads });
              toast.error('Failed to rename thread');
            }
          })
          .catch(() => {});
      },

      togglePinThread: async (threadId) => {
        const prevThreads = get().threads;
        const current = prevThreads.find((t) => t.id === threadId);
        const nextPinned = !(current?.isPinned ?? false);
        set((prev) => ({
          threads: prev.threads.map((t) =>
            t.id === threadId ? { ...t, isPinned: nextPinned } : t
          ),
        }));
        void fetch('/api/threads', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: threadId, isPinned: nextPinned }),
        })
          .then((res) => {
            if (!res.ok) {
              set({ threads: prevThreads });
              toast.error('Failed to update pin status');
            }
          })
          .catch(() => {});
      },

      moveThreadToWorkspace: async (threadId, workspaceId) => {
        const prevThreads = get().threads;
        set((prev) => ({
          threads: prev.threads.map((t) =>
            t.id === threadId ? { ...t, workspaceId } : t
          ),
        }));
        toast.success('Thread moved to workspace');
        void fetch('/api/threads', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: threadId, workspaceId }),
        })
          .then((res) => {
            if (!res.ok) {
              set({ threads: prevThreads });
              toast.error('Failed to move thread');
            }
          })
          .catch(() => {});
      },

      duplicateThread: (threadId) => {
        const source = get().threads.find((t) => t.id === threadId);
        if (!source) return null;
        const newId = generateClientUuid();
        const now = new Date().toISOString();
        const clonedThread: WorkspaceThread = {
          ...source,
          id: newId,
          title: `${source.title} (Copy)`.slice(0, 80),
          isPinned: false,
          updatedAt: now,
        };
        const sourceMessages = (get().messagesByThread[threadId] ?? []).map((m) => ({
          ...m,
          id: generateClientUuid(),
          threadId: newId,
        }));
        set((prev) => ({
          threads: [clonedThread, ...prev.threads],
          messagesByThread: {
            ...prev.messagesByThread,
            [newId]: sourceMessages,
          },
          activeThreadId: newId,
        }));
        if (!get().privacyMode && typeof fetch === 'function') {
          void fetch('/api/threads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sourceThreadId: threadId,
              newThreadId: newId,
            }),
          }).catch(() => {});
        }
        toast.success(`Duplicated "${source.title}"`);
        return newId;
      },

      deleteThread: async (threadId) => {
        const target = get().threads.find((t) => t.id === threadId);
        const messages = get().messagesByThread[threadId] ?? [];
        const handoff = get().handoffByThread[threadId] ?? null;

        set((prev) => {
          const nextMessages = { ...prev.messagesByThread };
          delete nextMessages[threadId];
          const nextHandoffs = { ...prev.handoffByThread };
          delete nextHandoffs[threadId];
          const trashedEntry: TrashedThreadRecord | null = target
            ? {
                thread: target,
                messages,
                handoff,
                trashedAt: new Date().toISOString(),
              }
            : null;
          return {
            threads: prev.threads.filter((t) => t.id !== threadId),
            messagesByThread: nextMessages,
            handoffByThread: nextHandoffs,
            trashedThreads: trashedEntry
              ? [
                  trashedEntry,
                  ...(prev.trashedThreads ?? []).filter(
                    (entry) => entry.thread.id !== threadId
                  ),
                ].slice(0, 30)
              : prev.trashedThreads ?? [],
            activeThreadId:
              prev.activeThreadId === threadId ? null : prev.activeThreadId,
          };
        });

        if (target) {
          if (!get().privacyMode) {
            void fetch(`/api/threads?id=${encodeURIComponent(threadId)}`, {
              method: 'DELETE',
            }).catch(() => {});
          }
          toast('Thread moved to Trash', {
            action: {
              label: 'Undo',
              onClick: () => get().restoreTrashedThread(threadId),
            },
          });
        }
      },

      restoreTrashedThread: (threadId) => {
        const entry = (get().trashedThreads ?? []).find(
          (item) => item.thread.id === threadId
        );
        if (!entry) return;
        set((prev) => ({
          trashedThreads: (prev.trashedThreads ?? []).filter(
            (item) => item.thread.id !== threadId
          ),
          threads: [
            entry.thread,
            ...prev.threads.filter((t) => t.id !== threadId),
          ],
          messagesByThread: {
            ...prev.messagesByThread,
            [threadId]: entry.messages,
          },
          handoffByThread: entry.handoff
            ? {
                ...prev.handoffByThread,
                [threadId]: entry.handoff,
              }
            : prev.handoffByThread,
        }));
        if (!get().privacyMode) {
          void fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: threadId, restore: true }),
          }).catch(() => {});
        }
        toast.success(`Restored "${entry.thread.title}"`);
      },

      permanentlyDeleteThread: async (threadId) => {
        set((prev) => ({
          trashedThreads: (prev.trashedThreads ?? []).filter(
            (item) => item.thread.id !== threadId
          ),
        }));
        void fetch(
          `/api/threads?id=${encodeURIComponent(threadId)}&permanent=true`,
          {
            method: 'DELETE',
          }
        ).catch(() => {});
      },

      emptyTrash: () => {
        set({ trashedThreads: [] });
        if (!get().privacyMode && typeof fetch === 'function') {
          void fetch('/api/threads?emptyTrash=true', {
            method: 'DELETE',
          }).catch(() => {});
        }
      },

      addPromptPreset: (preset) => {
        const cleanCmd = preset.command.startsWith('/')
          ? preset.command.trim()
          : `/${preset.command.trim()}`;
        const created: PromptPresetItem = {
          id: `preset-${generateClientUuid()}`,
          title: preset.title.trim() || 'Untitled Preset',
          command: cleanCmd === '/' ? '/preset' : cleanCmd,
          mode: preset.mode,
          prompt: preset.prompt,
        };
        set((prev) => ({
          promptPresets: [
            ...(prev.promptPresets ?? DEFAULT_PROMPT_PRESETS),
            created,
          ],
        }));
        if (!get().privacyMode) {
          void fetch('/api/presets', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: created.title,
              command: created.command,
              prompt: created.prompt,
              mode: created.mode,
            }),
          }).catch(() => {});
        }
        return created;
      },

      updatePromptPreset: (id, patch) => {
        set((prev) => ({
          promptPresets: (prev.promptPresets ?? DEFAULT_PROMPT_PRESETS).map(
            (p) =>
              p.id === id
                ? {
                    ...p,
                    ...patch,
                    command:
                      patch.command !== undefined
                        ? patch.command.startsWith('/')
                          ? patch.command
                          : `/${patch.command}`
                        : p.command,
                  }
                : p
          ),
        }));
        if (!get().privacyMode) {
          void fetch('/api/presets', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, ...patch }),
          }).catch(() => {});
        }
      },

      duplicatePromptPreset: (id) =>
        set((prev) => {
          const list = prev.promptPresets ?? DEFAULT_PROMPT_PRESETS;
          const idx = list.findIndex((p) => p.id === id);
          if (idx === -1) return prev;
          const src = list[idx];
          const copy: PromptPresetItem = {
            ...src,
            id: `preset-${generateClientUuid()}`,
            title: `${src.title} (Copy)`,
            command: `${src.command}-copy`,
          };
          const next = [...list];
          next.splice(idx + 1, 0, copy);
          return { promptPresets: next };
        }),

      deletePromptPreset: (id) => {
        set((prev) => ({
          promptPresets: (prev.promptPresets ?? DEFAULT_PROMPT_PRESETS).filter(
            (p) => p.id !== id
          ),
        }));
        if (!get().privacyMode) {
          void fetch(`/api/presets?id=${encodeURIComponent(id)}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
      },

      reorderPromptPreset: (id, direction) =>
        set((prev) => {
          const list = [...(prev.promptPresets ?? DEFAULT_PROMPT_PRESETS)];
          const idx = list.findIndex((p) => p.id === id);
          if (idx === -1) return prev;
          const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
          if (targetIdx < 0 || targetIdx >= list.length) return prev;
          const [moved] = list.splice(idx, 1);
          list.splice(targetIdx, 0, moved);
          return { promptPresets: list };
        }),

      openOrCreateArtifact: (params) => {
        const id = generateClientUuid();
        const now = new Date().toISOString();
        const defaultPath =
          params.artifactType === 'html'
            ? 'index.html'
            : params.artifactType === 'diagram'
              ? 'diagram.mmd'
              : params.artifactType === 'markdown'
                ? 'document.md'
                : `main.${params.language || 'txt'}`;
        const files: ArtifactFileEntry[] =
          params.files && params.files.length > 0
            ? params.files
            : params.content
              ? [
                  {
                    path: defaultPath,
                    language: params.language ?? null,
                    content: params.content,
                  },
                ]
              : [];

        const artifact: UnifiedArtifact = {
          id,
          threadId: params.threadId ?? get().activeThreadId ?? 'studio',
          title: params.title,
          artifactType: params.artifactType,
          language: params.language ?? null,
          currentVersion: 1,
          selectedVersion: 1,
          content: params.content ?? null,
          mediaUrl: params.mediaUrl ?? null,
          googleDocUrl: null,
          versions: [
            {
              versionNumber: 1,
              content: params.content ?? null,
              mediaUrl: params.mediaUrl ?? null,
              promptNote: params.promptNote ?? 'Initial version',
              createdAt: now,
            },
          ],
          files,
          activeFilePath: files[0]?.path,
          updatedAt: now,
        };

        set((prev) => ({
          artifactsById: {
            ...prev.artifactsById,
            [id]: artifact,
          },
          activeArtifactId: id,
          isCanvasOpen: true,
        }));

        if (
          !get().privacyMode &&
          typeof fetch === 'function' &&
          artifact.threadId !== 'studio'
        ) {
          void fetch('/api/artifacts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: artifact.id,
              threadId: artifact.threadId,
              title: artifact.title,
              artifactType: artifact.artifactType,
              language: artifact.language,
              content: artifact.content,
              mediaUrl: artifact.mediaUrl,
              promptNote: params.promptNote ?? 'Initial version',
              versionNumber: 1,
              files: artifact.files,
              activeFilePath: artifact.activeFilePath ?? null,
            }),
          }).catch(() => {});
        }

        return id;
      },

      setActiveArtifactId: (artifactId) => set({ activeArtifactId: artifactId }),

      appendArtifactVersion: (artifactId, { content, promptNote }) => {
        let persistedSnapshot: UnifiedArtifact | null = null;
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          const nextVersion = existing.currentVersion + 1;
          const now = new Date().toISOString();
          const updated: UnifiedArtifact = {
            ...existing,
            currentVersion: nextVersion,
            selectedVersion: nextVersion,
            content,
            versions: [
              ...existing.versions,
              {
                versionNumber: nextVersion,
                content,
                mediaUrl: existing.mediaUrl,
                promptNote: promptNote ?? `Revision v${nextVersion}`,
                createdAt: now,
              },
            ],
            updatedAt: now,
          };
          persistedSnapshot = updated;
          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: updated,
            },
          };
        });
        if (
          persistedSnapshot &&
          !get().privacyMode &&
          typeof fetch === 'function' &&
          (persistedSnapshot as UnifiedArtifact).threadId !== 'studio'
        ) {
          const snap = persistedSnapshot as UnifiedArtifact;
          void fetch('/api/artifacts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: snap.id,
              threadId: snap.threadId,
              title: snap.title,
              artifactType: snap.artifactType,
              language: snap.language,
              content: snap.content,
              mediaUrl: snap.mediaUrl,
              promptNote: promptNote ?? `Revision v${snap.currentVersion}`,
              versionNumber: snap.currentVersion,
              files: snap.files,
              activeFilePath: snap.activeFilePath ?? null,
            }),
          }).catch(() => {});
        }
      },

      selectArtifactVersion: (artifactId, versionNumber) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          const snap = existing.versions.find(
            (v) => v.versionNumber === versionNumber
          );
          if (!snap) return prev;
          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                selectedVersion: versionNumber,
                content: snap.content,
                mediaUrl: snap.mediaUrl,
              },
            },
          };
        }),

      restoreArtifactVersion: (artifactId, versionNumber) => {
        const existing = get().artifactsById[artifactId];
        if (!existing) return;
        const snap = existing.versions.find(
          (v) => v.versionNumber === versionNumber
        );
        if (!snap || !snap.content) return;
        get().appendArtifactVersion(artifactId, {
          content: snap.content,
          promptNote: `Restored from v${versionNumber}`,
        });
      },

      setArtifactGoogleDocUrl: (artifactId, url) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                googleDocUrl: url,
              },
            },
          };
        }),

      upsertStudioItem: (task) =>
        set((prev) => {
          const index = prev.studioItems.findIndex(
            (i) => i.taskId === task.taskId
          );
          if (index === -1) {
            return { studioItems: [task, ...prev.studioItems] };
          }
          const copy = [...prev.studioItems];
          copy[index] = {
            ...copy[index],
            ...task,
            isFavorite:
              task.isFavorite !== undefined
                ? task.isFavorite
                : copy[index].isFavorite,
          };
          return { studioItems: copy };
        }),

      toggleFavoriteStudioItem: (taskId) => {
        let nextFav = false;
        set((prev) => ({
          studioItems: prev.studioItems.map((item) => {
            if (item.taskId !== taskId) return item;
            nextFav = !item.isFavorite;
            return { ...item, isFavorite: nextFav };
          }),
        }));
        if (!get().privacyMode && typeof fetch === 'function') {
          void fetch(`/api/studio/jobs/${encodeURIComponent(taskId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'favorite', isFavorite: nextFav }),
          }).catch(() => {});
        }
      },

      cancelStudioJob: async (taskId) => {
        set((prev) => ({
          studioItems: prev.studioItems.map((item) =>
            item.taskId === taskId
              ? { ...item, status: 'cancelled', progress: 0, etaSeconds: 0 }
              : item
          ),
        }));
        if (typeof fetch === 'function') {
          await fetch(`/api/studio/jobs/${encodeURIComponent(taskId)}`, {
            method: 'DELETE',
          }).catch(() => {});
        }
      },

      reuseStudioSettings: (task) =>
        set({
          studioReuseDraft: {
            draftKey: generateClientUuid(),
            prompt: task.prompt,
            mediaType: task.mediaType,
            aspectRatio: task.aspectRatio,
            sourceImageUrl: task.sourceImageUrl,
            modelVersion: task.modelVersion,
            count: task.count,
            negativePrompt: task.negativePrompt,
            seed: task.seed,
            stylePreset: task.stylePreset,
            duration: task.duration,
            resolution: task.resolution,
            cameraMotion: task.cameraMotion,
          },
        }),

      consumeStudioReuseDraft: () => set({ studioReuseDraft: null }),

      setArtifactFiles: (artifactId, files, activeFilePath) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          const nextPath = activeFilePath ?? existing.activeFilePath ?? files[0]?.path;
          const activeEntry = files.find((f) => f.path === nextPath) ?? files[0];
          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                files,
                activeFilePath: activeEntry?.path,
                content: activeEntry?.content ?? existing.content,
                language: activeEntry?.language ?? existing.language,
              },
            },
          };
        }),

      selectArtifactFile: (artifactId, path) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing || !existing.files) return prev;
          const entry = existing.files.find((f) => f.path === path);
          if (!entry) return prev;
          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                activeFilePath: entry.path,
                content: entry.content,
                language: entry.language,
              },
            },
          };
        }),

      setCanvasSelectedSnippet: (snippet) =>
        set({ canvasSelectedSnippet: snippet }),

      appendCanvasConsoleLog: (level, message) =>
        set((prev) => ({
          canvasConsoleLogs: [
            ...(prev.canvasConsoleLogs ?? []).slice(-99),
            {
              id: generateClientUuid(),
              level,
              message,
              timestamp: new Date().toISOString(),
            },
          ],
        })),

      clearCanvasConsoleLogs: () => set({ canvasConsoleLogs: [] }),

      createThread: (params) => {
        const state = get();
        const id = params?.id ?? generateClientUuid();
        const now = new Date().toISOString();
        const newThread: WorkspaceThread = {
          id,
          workspaceId: state.activeWorkspaceId,
          title: params?.title
            ? truncateOnWordBoundary(params.title, 56)
            : 'New Conversation',
          activeModel: params?.modelId ?? state.activeModel,
          mode: state.mode,
          isPinned: false,
          updatedAt: now,
        };

        set((prev) => ({
          activeThreadId: id,
          threads: [newThread, ...prev.threads.filter((t) => t.id !== id)],
        }));

        return id;
      },

      switchModelWithHandoff: async (nextModelId, threadIdOverride) => {
        const normalizedNext = resolveActiveModelId(nextModelId);
        const state = get();
        const previousModelId = resolveActiveModelId(state.activeModel);
        const threadId = threadIdOverride ?? state.activeThreadId;
        const messages = threadId ? state.messagesByThread[threadId] ?? [] : [];

        set((prev) => ({
          activeModel: normalizedNext,
          recentModels:
            normalizedNext === 'auto'
              ? prev.recentModels
              : [
                  normalizedNext,
                  ...(prev.recentModels ?? []).filter(
                    (id) => id !== normalizedNext
                  ),
                ].slice(0, 4),
          threads: prev.threads.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  activeModel: normalizedNext,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
        }));

        if (threadId && threadId !== 'new') {
          fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: threadId,
              activeModel: normalizedNext,
            }),
          }).catch(() => {});
        }

        if (
          !threadId ||
          threadId === 'new' ||
          previousModelId === normalizedNext ||
          messages.length === 0
        ) {
          return;
        }

        await get().compressThreadContextNow(
          threadId,
          previousModelId,
          normalizedNext
        );
      },

      compressThreadContextNow: async (
        threadId,
        previousModelIdOverride?: string,
        nextModelIdOverride?: string
      ) => {
        const state = get();
        const messages = state.messagesByThread[threadId] ?? [];
        if (messages.length === 0) {
          toast.info('Send a message first to build a context ledger.');
          return;
        }
        const prevModel = previousModelIdOverride ?? state.activeModel;
        const nextModel = nextModelIdOverride ?? state.activeModel;

        try {
          const res = await fetch('/api/handoff', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              previousModelId: prevModel,
              nextModelId: nextModel,
              orchestratorModelId: get().orchestratorModel,
              messages: messages.map((m) => ({
                role: m.role,
                content: m.content,
              })),
              previousLedger: state.handoffByThread[threadId] ?? null,
            }),
          });

          if (!res.ok) return;
          const data = (await res.json()) as { ledger?: HandoffLedger };
          if (data.ledger) {
            set((prev) => ({
              handoffByThread: {
                ...prev.handoffByThread,
                [threadId]: data.ledger!,
              },
            }));
            const modelName =
              getModelById(nextModel, state.customModels)?.name ?? nextModel;
            toast.success(`Context handoff synced for ${modelName}`);
          }
        } catch {
          // Non-fatal
        }
      },

      stopStreaming: () => {
        const state = get();
        const threadId = state.streamingThreadId;
        const controller = state.activeAbortController;
        if (controller) {
          controller.abort();
        }
        if (threadId) {
          const msgs = state.messagesByThread[threadId] ?? [];
          const lastMsg = msgs[msgs.length - 1];
          if (lastMsg && lastMsg.role === 'assistant') {
            const buffered = getStreamingBufferText(lastMsg.id);
            if (buffered !== undefined) {
              clearStreamingBuffer(lastMsg.id);
              set((prev) => ({
                streamingThreadId: null,
                activeAbortController: null,
                messagesByThread: {
                  ...prev.messagesByThread,
                  [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                    m.id === lastMsg.id
                      ? {
                          ...m,
                          content: buffered || m.content,
                          status: 'stopped',
                        }
                      : m
                  ),
                },
              }));
              return;
            }
          }
        }
        set({
          streamingThreadId: null,
          activeAbortController: null,
        });
      },

      sendChatMessage: async ({
        threadId,
        content,
        attachments = [],
        modelIdOverride,
        branchAnchorId,
        branchTargetRole,
        historyOverride,
      }) => {
        const trimmed = content.trim();
        if (!trimmed) {
          return threadId ?? '';
        }

        const state = get();
        if (state.activeAbortController) {
          state.activeAbortController.abort();
        }

        const targetModelId = modelIdOverride ?? state.activeModel;
        const resolvedThreadId = ensureThreadInStore(get, set, {
          threadId,
          title: trimmed,
          modelId: targetModelId,
          mode: 'chat',
        });

        const activeWorkspace = state.workspaces.find(
          (w) => w.id === state.activeWorkspaceId
        );
        const activeThread = get().threads.find(
          (t) => t.id === resolvedThreadId
        );

        const priorMessages = get().messagesByThread[resolvedThreadId] ?? [];
        const isFirstTurn = priorMessages.length === 0 && !historyOverride;
        if (!historyOverride) {
          get().pushPromptHistory(trimmed);
        }
        const userMessageId = generateClientUuid();
        const assistantMessageId = generateClientUuid();
        const now = new Date().toISOString();

        const userMsg: UnifiedMessage = {
          id: userMessageId,
          threadId: resolvedThreadId,
          role: 'user',
          content: trimmed,
          modelId: null,
          branchAnchorId:
            branchAnchorId && branchTargetRole === 'user'
              ? branchAnchorId
              : undefined,
          attachments,
          citations: [],
          createdAt: now,
        };

        const assistantMsg: UnifiedMessage = {
          id: assistantMessageId,
          threadId: resolvedThreadId,
          role: 'assistant',
          content: '',
          modelId: targetModelId,
          branchAnchorId:
            branchAnchorId && branchTargetRole === 'assistant'
              ? branchAnchorId
              : undefined,
          attachments: [],
          citations: [],
          createdAt: now,
        };

        const abortController = new AbortController();
        const nextThreadMessages = historyOverride
          ? [...priorMessages, assistantMsg]
          : [...priorMessages, userMsg, assistantMsg];

        set((prev) => {
          const nextBranchesByThread = { ...(prev.branchesByThread ?? {}) };
          if (branchAnchorId) {
            const threadBranches = { ...(nextBranchesByThread[resolvedThreadId] ?? {}) };
            const existingRecord = threadBranches[branchAnchorId];
            if (existingRecord) {
              const anchorIdx = nextThreadMessages.findIndex(
                (m) => m.id === branchAnchorId || m.branchAnchorId === branchAnchorId
              );
              const newSlice =
                anchorIdx !== -1
                  ? nextThreadMessages.slice(anchorIdx)
                  : [userMsg, assistantMsg];
              const updatedBranches = [...existingRecord.branches];
              updatedBranches[existingRecord.activeIndex] = newSlice;
              threadBranches[branchAnchorId] = {
                ...existingRecord,
                branches: updatedBranches,
              };
              nextBranchesByThread[resolvedThreadId] = threadBranches;
            }
          }

          return {
            streamingThreadId: resolvedThreadId,
            activeAbortController: abortController,
            lastErrorMessage: null,
            lastErrorRawDetails: null,
            lastFallbackNotice: null,
            lastRetryPayload: {
              threadId: resolvedThreadId,
              content: trimmed,
              attachments,
              modelIdOverride,
            },
            messagesByThread: {
              ...prev.messagesByThread,
              [resolvedThreadId]: nextThreadMessages,
            },
            branchesByThread: nextBranchesByThread,
          };
        });

        const payloadMessages = historyOverride
          ? historyOverride
          : [...priorMessages, userMsg].map((m) => ({
              role: m.role,
              content: m.content,
            }));

        let accumulatedText = '';
        let resolvedModelId = targetModelId;
        let receivedUsageEvent = false;
        let isAutoRouted = false;
        let activeRoutingReason = '';
        let activeRoutingPolicy: RoutingPolicy = get().routingPolicy ?? 'best_quality';
        let activeOrchestratorSource: 'llm' | 'heuristic' | undefined;

        const appendRoutingLog = (usage: TokenUsage) => {
          if (!isAutoRouted) return;
          const baselineCostUsd = estimateCostUsd(
            'gemini-4-hydrogen',
            usage.promptTokens,
            usage.completionTokens
          );
          const actualCostUsd = usage.estimatedCostUsd ?? 0;
          const estimatedSavingsUsd = Math.max(
            0,
            Number((baselineCostUsd - actualCostUsd).toFixed(6))
          );
          const entry: RoutingLogEntry = {
            id: generateClientUuid(),
            threadId: resolvedThreadId,
            promptPreview: trimmed.slice(0, 96),
            selectedModelId: resolvedModelId,
            policy: activeRoutingPolicy,
            reason: activeRoutingReason || 'Smart auto-route selection',
            orchestratorSource: activeOrchestratorSource,
            estimatedCostUsd: actualCostUsd,
            baselineCostUsd,
            estimatedSavingsUsd,
            createdAt: new Date().toISOString(),
          };
          set((prev) => ({
            routingLogs: [entry, ...(prev.routingLogs ?? [])].slice(0, 80),
          }));
        };

        try {
          const clientMessageId = generateClientUuid();
          const chatRequestBody: ChatRequestInput = {
            threadId: resolvedThreadId,
            workspaceId: get().activeWorkspaceId,
            clientMessageId,
            modelId: targetModelId,
            routingPolicy: activeRoutingPolicy,
            orchestratorModelId: get().orchestratorModel,
            messages: payloadMessages,
            attachments,
            tavilyEnabled: get().tavilyEnabled,
            handoffSummary: get().handoffByThread[resolvedThreadId] ?? null,
            systemPrompt: activeWorkspace?.systemPrompt ?? undefined,
            threadSystemPrompt: activeThread?.systemPrompt ?? undefined,
            pinnedContexts: get().pinnedContextByThread[resolvedThreadId] ?? [],
            modelParams: get().modelParams,
            demoPreviewMode: get().demoPreviewMode,
            assistantMessageId,
          };
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortController.signal,
            body: JSON.stringify(chatRequestBody),
          });

          if (!response.ok || !response.body) {
            const errPayload = (await response
              .json()
              .catch(() => ({}))) as {
              code?: string;
              error?: string;
              message?: string;
            };
            if (response.status === 401 || errPayload.code === 'AUTH_REQUIRED') {
              throw new Error('AUTH_REQUIRED: Sign in to Looma to send requests.');
            }
            throw new Error(
              errPayload.message ||
                errPayload.error ||
                `Chat request failed (${response.status})`
            );
          }

          const reader = response.body.getReader();
          const parser = createSseEventParser<ChatSSEEvent>();
          let flushedFinalContent = false;
          const commitStreamingContentToStore = (
            status: 'streaming' | 'complete' | 'stopped'
          ) => {
            if (!accumulatedText && status === 'streaming') return;
            set((prev) => ({
              messagesByThread: {
                ...prev.messagesByThread,
                [resolvedThreadId]: (
                  prev.messagesByThread[resolvedThreadId] ?? []
                ).map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, content: accumulatedText, status }
                    : m
                ),
              },
            }));
          };

          const handleEvent = (event: ChatSSEEvent) => {
            if (event.type === 'title') {
              const nextTitle = event.title.trim();
              if (nextTitle) {
                set((prev) => ({
                  threads: prev.threads.map((t) =>
                    t.id === event.threadId ? { ...t, title: nextTitle } : t
                  ),
                }));
              }
            } else if (event.type === 'meta') {
              resolvedModelId = event.resolvedModel ?? event.modelId;
              isAutoRouted = Boolean(event.autoRouted);
              activeRoutingReason =
                event.routing?.reason ?? event.routingReason ?? '';
              activeOrchestratorSource = event.orchestratorSource;
              if (event.routingPolicy) {
                activeRoutingPolicy = event.routingPolicy;
              }
              const fallbackInfo: ErrorFallbackInfo | null = event.fallbackUsed
                ? {
                    requestedModelId: event.requestedModelId,
                    resolvedModelId,
                    failedModelId: event.failedModelId,
                    failureCode: event.failureCode,
                    reason:
                      event.fallbackReason ??
                      'Primary provider unavailable, switched automatically.',
                    rawError: event.rawFallbackError,
                    restarted: event.restarted,
                    capabilityWarning: event.capabilityWarning,
                  }
                : null;
              if (
                fallbackInfo &&
                (fallbackInfo.failureCode === '429' ||
                  /429|rate.?limit/i.test(fallbackInfo.reason))
              ) {
                const reqDef = getModelById(
                  event.failedModelId ?? event.requestedModelId,
                  get().customModels
                );
                if (reqDef && !reqDef.isAutoRoute) {
                  get().markProviderRateLimited(reqDef.provider);
                }
              }

              set((prev) => ({
                lastFallbackNotice: fallbackInfo,
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === assistantMessageId
                      ? {
                          ...m,
                          modelId: resolvedModelId,
                          status: 'streaming',
                          autoRouted: Boolean(event.autoRouted),
                          routingReason:
                            event.routing?.reason ?? event.routingReason,
                          routing: event.routing,
                          routingPolicy: event.routingPolicy,
                          orchestratedBy: event.orchestratedBy,
                          fallbackInfo,
                        }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'tool_call') {
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === assistantMessageId
                      ? {
                          ...m,
                          toolCalls: [...(m.toolCalls ?? []), event.toolCall],
                        }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'citations') {
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === assistantMessageId
                      ? { ...m, citations: event.citations }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'delta') {
              accumulatedText += event.text;
              appendStreamingBufferText(assistantMessageId, event.text);
            } else if (event.type === 'usage') {
              receivedUsageEvent = true;
              const total =
                event.usage.promptTokens + event.usage.completionTokens;
              get().addSessionUsage(total, event.usage.estimatedCostUsd, {
                modelId: resolvedModelId,
                inputTokens: event.usage.promptTokens,
                outputTokens: event.usage.completionTokens,
                cachedTokens: event.usage.cachedTokens ?? 0,
                threadId: resolvedThreadId,
              });
              appendRoutingLog(event.usage);
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === assistantMessageId
                      ? { ...m, tokenUsage: event.usage }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'error') {
              flushedFinalContent = true;
              clearStreamingBuffer(assistantMessageId);
              if (/429|rate.?limit/i.test(event.message)) {
                const reqDef = getModelById(resolvedModelId, get().customModels);
                if (reqDef) get().markProviderRateLimited(reqDef.provider);
              }
              set((prev) => ({
                lastErrorMessage: event.message,
                lastErrorRawDetails: event.rawDetails ?? null,
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === assistantMessageId
                      ? {
                          ...m,
                          content:
                            accumulatedText.trim().length > 0
                              ? accumulatedText
                              : `⚠️ **Stream Error:** ${event.message}`,
                          isError: accumulatedText.trim().length === 0,
                          status:
                            accumulatedText.trim().length > 0
                              ? 'stopped'
                              : 'complete',
                        }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'done') {
              flushedFinalContent = true;
              clearStreamingBuffer(assistantMessageId);
              commitStreamingContentToStore(event.status ?? 'complete');
              const extracted = extractArtifactFromContent(accumulatedText, {
                forceMarkdownIfCanvasCommand: trimmed.startsWith('/canvas'),
              });
              if (extracted) {
                get().openOrCreateArtifact({
                  threadId: resolvedThreadId,
                  title: extracted.title,
                  artifactType: extracted.artifactType,
                  language: extracted.language,
                  content: extracted.content,
                  promptNote: trimmed.slice(0, 120),
                });
              }
              if (
                isFirstTurn &&
                accumulatedText.trim().length > 0 &&
                !get().privacyMode &&
                typeof fetch === 'function' &&
                typeof window !== 'undefined'
              ) {
                // Server /api/chat schedules auto-titling inside after(); sync updated title without a duplicate LLM call
                window.setTimeout(() => {
                  void fetch('/api/threads?limit=25')
                    .then((res) => (res?.ok ? res.json() : null))
                    .then(
                      (
                        data: {
                          threads?: Array<{ id: string; title: string }>;
                        } | null
                      ) => {
                        const match = data?.threads?.find(
                          (t) => t.id === resolvedThreadId
                        );
                        if (!match?.title?.trim()) return;
                        set((prev) => ({
                          threads: prev.threads.map((t) =>
                            t.id === resolvedThreadId
                              ? { ...t, title: match.title }
                              : t
                          ),
                        }));
                      }
                    )
                    .catch(() => {});
                }, 1400);
              }
            }
          };

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                for (const flushedEvent of parser.flush()) {
                  handleEvent(flushedEvent);
                }
                if (!flushedFinalContent && accumulatedText.length > 0) {
                  commitStreamingContentToStore(
                    abortController.signal.aborted ? 'stopped' : 'complete'
                  );
                }
                break;
              }
              if (value) {
                for (const event of parser.push(value)) {
                  handleEvent(event);
                }
              }
            }
          } finally {
            clearStreamingBuffer(assistantMessageId);
            if (!flushedFinalContent && accumulatedText.length > 0) {
              commitStreamingContentToStore(
                abortController.signal.aborted ? 'stopped' : 'complete'
              );
            }
          }

          if (!receivedUsageEvent && accumulatedText.length > 0) {
            const estInput = Math.max(12, Math.ceil(trimmed.length / 4));
            const estOutput = Math.max(
              4,
              Math.ceil(accumulatedText.length / 4)
            );
            const fallbackUsage: TokenUsage = {
              promptTokens: estInput,
              completionTokens: estOutput,
              estimatedCostUsd: estimateCostUsd(
                resolvedModelId,
                estInput,
                estOutput
              ),
            };
            get().addSessionUsage(
              estInput + estOutput,
              fallbackUsage.estimatedCostUsd,
              {
                modelId: resolvedModelId,
                inputTokens: estInput,
                outputTokens: estOutput,
                cachedTokens: 0,
                threadId: resolvedThreadId,
              }
            );
            appendRoutingLog(fallbackUsage);
            set((prev) => ({
              messagesByThread: {
                ...prev.messagesByThread,
                [resolvedThreadId]: (
                  prev.messagesByThread[resolvedThreadId] ?? []
                ).map((m) =>
                  m.id === assistantMessageId
                    ? { ...m, tokenUsage: fallbackUsage }
                    : m
                ),
              },
            }));
          }

          if (accumulatedText.trim().length === 0) {
            const fallbackErrMsg =
              get().lastErrorMessage ||
              'No output generated by model stream. Verify API keys in Settings or retry with another model.';
            set((prev) => ({
              lastErrorMessage: fallbackErrMsg,
              messagesByThread: {
                ...prev.messagesByThread,
                [resolvedThreadId]: (
                  prev.messagesByThread[resolvedThreadId] ?? []
                ).map((m) =>
                  m.id === assistantMessageId && !m.content.trim()
                    ? {
                        ...m,
                        content: `⚠️ ${fallbackErrMsg}`,
                        isError: true,
                      }
                    : m
                ),
              },
            }));
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            // Clean abort by user
          } else {
            const msg =
              err instanceof Error ? err.message : 'Streaming failed';
            set((prev) => ({
              lastErrorMessage: msg,
              messagesByThread: {
                ...prev.messagesByThread,
                [resolvedThreadId]: (
                  prev.messagesByThread[resolvedThreadId] ?? []
                ).map((m) =>
                  m.id === assistantMessageId && !m.content.trim()
                    ? {
                        ...m,
                        content: `⚠️ **Request Failed:** ${msg}`,
                        isError: true,
                      }
                    : m
                ),
              },
            }));
          }
        } finally {
          set({
            streamingThreadId: null,
            activeAbortController: null,
          });
        }

        return resolvedThreadId;
      },

      retryLastChatMessage: async () => {
        const retry = get().lastRetryPayload;
        if (!retry) return;
        const msgs = get().messagesByThread[retry.threadId] ?? [];
        const trimmedHistory =
          msgs.length > 0 && msgs[msgs.length - 1]?.role === 'assistant'
            ? msgs.slice(0, -1)
            : msgs;
        set((prev) => ({
          lastErrorMessage: null,
          messagesByThread: {
            ...prev.messagesByThread,
            [retry.threadId]: trimmedHistory,
          },
        }));
        await get().sendChatMessage({
          threadId: retry.threadId,
          content: retry.content,
          attachments: retry.attachments,
          modelIdOverride: retry.modelIdOverride,
          historyOverride: trimmedHistory.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        });
      },

      editAndResendMessage: async (threadId, userMessageId, newContent) => {
        const trimmed = newContent.trim();
        if (!trimmed) return;
        const messages = get().messagesByThread[threadId] ?? [];
        const idx = messages.findIndex((m) => m.id === userMessageId);
        if (idx === -1) return;

        const targetUser = messages[idx];
        const prefix = messages.slice(0, idx);
        const currentSlice = messages.slice(idx);
        const anchorId = targetUser.branchAnchorId ?? targetUser.id;
        const taggedCurrentSlice = currentSlice.map((m, sliceIdx) =>
          sliceIdx === 0 ? { ...m, branchAnchorId: anchorId } : m
        );

        const existingRecord = get().branchesByThread?.[threadId]?.[anchorId];
        const priorBranches = existingRecord
          ? existingRecord.branches.map((branch, bIdx) =>
              bIdx === existingRecord.activeIndex ? taggedCurrentSlice : branch
            )
          : [taggedCurrentSlice];
        const nextActiveIndex = priorBranches.length;

        set((prev) => ({
          messagesByThread: {
            ...prev.messagesByThread,
            [threadId]: prefix,
          },
          branchesByThread: {
            ...(prev.branchesByThread ?? {}),
            [threadId]: {
              ...(prev.branchesByThread?.[threadId] ?? {}),
              [anchorId]: {
                anchorId,
                branches: [...priorBranches, []],
                activeIndex: nextActiveIndex,
              },
            },
          },
        }));

        await get().sendChatMessage({
          threadId,
          content: trimmed,
          attachments: targetUser.attachments,
          branchAnchorId: anchorId,
          branchTargetRole: 'user',
        });
      },

      sendCompareMessage: async ({ threadId, content, attachments = [] }) => {
        const trimmed = content.trim();
        if (!trimmed) return threadId ?? '';

        const state = get();
        if (state.activeAbortController) {
          state.activeAbortController.abort();
        }
        get().pushPromptHistory(trimmed);

        const models = state.compareModels.slice(0, 4);
        const resolvedThreadId = ensureThreadInStore(get, set, {
          threadId,
          title: trimmed,
          modelId: models[0] ?? state.activeModel,
          mode: 'compare',
        });

        const activeWorkspace = state.workspaces.find(
          (w) => w.id === state.activeWorkspaceId
        );
        const activeThread = get().threads.find(
          (t) => t.id === resolvedThreadId
        );

        const priorMessages = get().messagesByThread[resolvedThreadId] ?? [];
        const userMessageId = generateClientUuid();
        const compareGroupId = generateClientUuid();
        const now = new Date().toISOString();

        const userMsg: UnifiedMessage = {
          id: userMessageId,
          threadId: resolvedThreadId,
          role: 'user',
          content: trimmed,
          modelId: null,
          attachments,
          citations: [],
          createdAt: now,
        };

        const columnPlaceholders: UnifiedMessage[] = models.map((modelId) => ({
          id: generateClientUuid(),
          threadId: resolvedThreadId,
          role: 'assistant',
          content: '',
          modelId,
          compareGroupId,
          isSynthesized: false,
          attachments: [],
          citations: [],
          createdAt: now,
        }));

        const columnMessageIds = new Map<string, string>();
        models.forEach((mId, index) => {
          columnMessageIds.set(mId, columnPlaceholders[index].id);
        });

        const abortController = new AbortController();

        set((prev) => ({
          streamingThreadId: resolvedThreadId,
          activeAbortController: abortController,
          lastErrorMessage: null,
          messagesByThread: {
            ...prev.messagesByThread,
            [resolvedThreadId]: [
              ...priorMessages,
              userMsg,
              ...columnPlaceholders,
            ],
          },
        }));

        try {
          const compareRequestBody: CompareRequestInput = {
            threadId: resolvedThreadId,
            workspaceId: get().activeWorkspaceId,
            compareGroupId,
            models,
            messages: [...priorMessages, userMsg].map((m) => ({
              role: m.role,
              content: m.content,
            })),
            attachments,
            tavilyEnabled: get().tavilyEnabled,
            handoffSummary: get().handoffByThread[resolvedThreadId] ?? null,
            systemPrompt: activeWorkspace?.systemPrompt ?? undefined,
            threadSystemPrompt: activeThread?.systemPrompt ?? undefined,
            pinnedContexts: get().pinnedContextByThread[resolvedThreadId] ?? [],
            modelParams: get().modelParams,
            demoPreviewMode: get().demoPreviewMode,
          };
          const response = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortController.signal,
            body: JSON.stringify(compareRequestBody),
          });

          if (!response.ok || !response.body) {
            const errPayload = (await response
              .json()
              .catch(() => ({}))) as {
              code?: string;
              error?: string;
              message?: string;
            };
            if (response.status === 401 || errPayload.code === 'AUTH_REQUIRED') {
              throw new Error('AUTH_REQUIRED: Sign in to Looma to compare models.');
            }
            throw new Error(
              errPayload.message ||
                errPayload.error ||
                `Compare request failed (${response.status})`
            );
          }

          const reader = response.body.getReader();
          const parser = createSseEventParser<CompareSSEEvent>();
          let sharedCitations: CitationRef[] = [];
          const compareCoalescer = createStreamCoalescer((batchedByTargetId) => {
            set((prev) => ({
              messagesByThread: {
                ...prev.messagesByThread,
                [resolvedThreadId]: (
                  prev.messagesByThread[resolvedThreadId] ?? []
                ).map((m) => {
                  const chunk = batchedByTargetId[m.id];
                  return chunk ? { ...m, content: m.content + chunk } : m;
                }),
              },
            }));
          });

          const handleCompareEvent = (event: CompareSSEEvent) => {
            if (event.type === 'citations') {
              sharedCitations = event.citations;
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.compareGroupId === compareGroupId &&
                    m.role === 'assistant'
                      ? { ...m, citations: sharedCitations }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'column-meta') {
              const targetId = columnMessageIds.get(event.modelId);
              if (!targetId) return;
              const resolvedModelId = event.resolvedModelId ?? event.modelId;
              const fallbackInfo = event.fallbackUsed
                ? {
                    requestedModelId: event.requestedModelId,
                    resolvedModelId,
                    reason: event.fallbackReason ?? 'Fallback used',
                  }
                : null;
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === targetId
                      ? {
                          ...m,
                          modelId: resolvedModelId,
                          fallbackInfo,
                          citations: sharedCitations,
                        }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'column-delta') {
              const targetId = columnMessageIds.get(event.modelId);
              if (!targetId) return;
              compareCoalescer.push(targetId, event.text);
            } else if (event.type === 'column-usage') {
              compareCoalescer.flush();
              const targetId = columnMessageIds.get(event.modelId);
              if (!targetId) return;
              const total =
                event.usage.promptTokens + event.usage.completionTokens;
              get().addSessionUsage(total, event.usage.estimatedCostUsd, {
                modelId: event.modelId,
                inputTokens: event.usage.promptTokens,
                outputTokens: event.usage.completionTokens,
              });
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === targetId ? { ...m, tokenUsage: event.usage } : m
                  ),
                },
              }));
            } else if (event.type === 'column-error') {
              compareCoalescer.flush();
              const targetId = columnMessageIds.get(event.modelId);
              if (!targetId) return;
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [resolvedThreadId]: (
                    prev.messagesByThread[resolvedThreadId] ?? []
                  ).map((m) =>
                    m.id === targetId
                      ? {
                          ...m,
                          content: `Error: ${event.message}`,
                          isError: true,
                        }
                      : m
                  ),
                },
              }));
            } else if (event.type === 'column-done') {
              compareCoalescer.flush();
              const targetId = columnMessageIds.get(event.modelId);
              const resolvedModelId = event.resolvedModelId ?? event.modelId;
              if (targetId) {
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [resolvedThreadId]: (
                      prev.messagesByThread[resolvedThreadId] ?? []
                    ).map((m) =>
                      m.id === targetId
                        ? {
                            ...m,
                            modelId: resolvedModelId,
                            ...(typeof event.latencyMs === 'number'
                              ? { compareLatencyMs: event.latencyMs }
                              : {}),
                          }
                        : m
                    ),
                  },
                }));
              }
            } else if (event.type === 'done') {
              compareCoalescer.flush();
            }
          };

          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                for (const flushedEvent of parser.flush()) {
                  handleCompareEvent(flushedEvent);
                }
                compareCoalescer.flush();
                break;
              }
              if (value) {
                for (const event of parser.push(value)) {
                  handleCompareEvent(event);
                }
              }
            }
          } finally {
            compareCoalescer.flush();
            compareCoalescer.cancel();
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            // User aborted
          } else {
            const msg =
              err instanceof Error ? err.message : 'Split Compare failed';
            set({ lastErrorMessage: msg });
          }
        } finally {
          set({
            streamingThreadId: null,
            activeAbortController: null,
          });
        }

        return resolvedThreadId;
      },

      judgeCompareGroup: async (threadId, compareGroupId, criteria) => {
        const messages = get().messagesByThread[threadId] ?? [];
        const columns = messages.filter(
          (m) =>
            m.compareGroupId === compareGroupId &&
            m.role === 'assistant' &&
            !m.isSynthesized &&
            !m.isError &&
            m.content.trim().length > 0
        );
        if (columns.length < 2) return;

        const userQuestion =
          messages.find(
            (m) => m.compareGroupId === compareGroupId && m.role === 'user'
          )?.content ?? '';

        set({ synthesizingGroupId: compareGroupId });

        try {
          const res = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              compareGroupId,
              judge: true,
              judgeCriteria: criteria,
              synthesizerModelId: get().orchestratorModel,
              orchestratorModelId: get().orchestratorModel,
              messages: userQuestion
                ? [{ role: 'user', content: userQuestion }]
                : [{ role: 'user', content: 'Evaluate responses' }],
              columnResponses: columns.map((c) => ({
                modelId: c.modelId ?? 'unknown',
                content: c.content,
              })),
              demoPreviewMode: get().demoPreviewMode,
            }),
          });

          if (!res.ok) {
            const errJson = (await res.json().catch(() => ({}))) as {
              message?: string;
              error?: string;
            };
            throw new Error(
              errJson.message ||
                errJson.error ||
                `Judge evaluation failed (${res.status})`
            );
          }

          const data = (await res.json()) as {
            persistedEval?: boolean;
            judgeResult?: JudgeEvaluationResult;
          };
          if (data.judgeResult) {
            set((prev) => ({
              compareJudgeByGroup: {
                ...(prev.compareJudgeByGroup ?? {}),
                [compareGroupId]: data.judgeResult!,
              },
            }));
            if (!data.persistedEval) {
              void fetch('/api/compare/eval', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  threadId,
                  compareGroupId,
                  winnerModel: data.judgeResult.winnerModelId,
                  judgeModel: data.judgeResult.evaluatedBy,
                  judgeScores: data.judgeResult.scores,
                  notes: data.judgeResult.summary,
                  models: columns
                    .map((c) => c.modelId)
                    .filter((id): id is string => Boolean(id)),
                }),
              }).catch(() => {});
            }
          }
        } catch (err) {
          toast.error(
            err instanceof Error ? err.message : 'Judge evaluation failed'
          );
        } finally {
          set({ synthesizingGroupId: null });
        }
      },

      retryCompareColumn: async (threadId, compareGroupId, modelId) => {
        const messages = get().messagesByThread[threadId] ?? [];
        const userMsgIdx = messages.findIndex(
          (m) => m.compareGroupId === compareGroupId && m.role === 'user'
        );
        const columnMsg = messages.find(
          (m) =>
            m.compareGroupId === compareGroupId &&
            m.role === 'assistant' &&
            !m.isSynthesized &&
            m.modelId === modelId
        );
        if (userMsgIdx === -1 || !columnMsg) return;

        const userMsg = messages[userMsgIdx];
        const historyBeforeUser = messages.slice(0, userMsgIdx);
        const activeWorkspace = get().workspaces.find(
          (w) => w.id === get().activeWorkspaceId
        );
        const activeThread = get().threads.find((t) => t.id === threadId);

        set((prev) => ({
          streamingThreadId: threadId,
          messagesByThread: {
            ...prev.messagesByThread,
            [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
              m.id === columnMsg.id
                ? {
                    ...m,
                    content: '',
                    isError: false,
                    compareLatencyMs: undefined,
                    tokenUsage: null,
                  }
                : m
            ),
          },
        }));

        try {
          const response = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              workspaceId: get().activeWorkspaceId,
              compareGroupId,
              models: [modelId],
              messages: [...historyBeforeUser, userMsg].map((m) => ({
                role: m.role,
                content: m.content,
              })),
              attachments: userMsg.attachments,
              tavilyEnabled: get().tavilyEnabled,
              handoffSummary: get().handoffByThread[threadId] ?? null,
              systemPrompt: activeWorkspace?.systemPrompt ?? undefined,
              threadSystemPrompt: activeThread?.systemPrompt ?? undefined,
              pinnedContexts: get().pinnedContextByThread[threadId] ?? [],
              modelParams: get().modelParams,
              demoPreviewMode: get().demoPreviewMode,
            }),
          });
          if (!response.ok || !response.body) {
            throw new Error(`Retry failed (${response.status})`);
          }
          const reader = response.body.getReader();
          const parser = createSseEventParser<CompareSSEEvent>();
          const retryCoalescer = createStreamCoalescer((batchedByTargetId) => {
            const chunk = batchedByTargetId[columnMsg.id];
            if (!chunk) return;
            set((prev) => ({
              messagesByThread: {
                ...prev.messagesByThread,
                [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                  m.id === columnMsg.id
                    ? { ...m, content: m.content + chunk }
                    : m
                ),
              },
            }));
          });
          while (true) {
            const { done, value } = await reader.read();
            const events = done
              ? parser.flush()
              : value
                ? parser.push(value)
                : [];
            for (const ev of events) {
              if (ev.type === 'column-meta' && ev.modelId === modelId) {
                const resolvedId = ev.resolvedModelId ?? ev.modelId;
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                      m.id === columnMsg.id
                        ? {
                            ...m,
                            modelId: resolvedId,
                            fallbackInfo: ev.fallbackUsed
                              ? {
                                  requestedModelId: ev.requestedModelId,
                                  resolvedModelId: resolvedId,
                                  reason: ev.fallbackReason ?? 'Fallback used',
                                }
                              : null,
                          }
                        : m
                    ),
                  },
                }));
              } else if (ev.type === 'column-delta' && ev.modelId === modelId) {
                retryCoalescer.push(columnMsg.id, ev.text);
              } else if (ev.type === 'column-usage' && ev.modelId === modelId) {
                retryCoalescer.flush();
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                      m.id === columnMsg.id ? { ...m, tokenUsage: ev.usage } : m
                    ),
                  },
                }));
              } else if (ev.type === 'column-done' && ev.modelId === modelId) {
                retryCoalescer.flush();
                const resolvedId = ev.resolvedModelId ?? ev.modelId;
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                      m.id === columnMsg.id
                        ? {
                            ...m,
                            modelId: resolvedId,
                            compareLatencyMs: ev.latencyMs,
                          }
                        : m
                    ),
                  },
                }));
              } else if (ev.type === 'column-error' && ev.modelId === modelId) {
                retryCoalescer.flush();
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                      m.id === columnMsg.id
                        ? { ...m, content: `Error: ${ev.message}`, isError: true }
                        : m
                    ),
                  },
                }));
              }
            }
            if (done) {
              retryCoalescer.flush();
              break;
            }
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Retry failed';
          set((prev) => ({
            messagesByThread: {
              ...prev.messagesByThread,
              [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                m.id === columnMsg.id
                  ? { ...m, content: `Error: ${msg}`, isError: true }
                  : m
              ),
            },
          }));
        } finally {
          set({ streamingThreadId: null });
        }
      },

      continueWithCompareModel: (modelId, threadIdOverride) => {
        const normalized = resolveActiveModelId(modelId);
        const resolvedThreadId = threadIdOverride ?? get().activeThreadId;
        const modelDef = getModelById(normalized, get().customModels);

        set((prev) => ({
          activeModel: normalized,
          mode: 'chat',
          threads: resolvedThreadId
            ? prev.threads.map((t) =>
                t.id === resolvedThreadId
                  ? {
                      ...t,
                      activeModel: normalized,
                      mode: 'chat',
                      updatedAt: new Date().toISOString(),
                    }
                  : t
              )
            : prev.threads,
        }));

        if (resolvedThreadId && typeof fetch === 'function') {
          void fetch('/api/threads', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: resolvedThreadId,
              activeModel: normalized,
              mode: 'chat',
            }),
          }).catch(() => {});
        }
        toast.success(
          `Continuing conversation with ${modelDef?.name ?? normalized}`
        );
      },

      synthesizeCompareGroup: async (threadId, compareGroupId) => {
        const messages = get().messagesByThread[threadId] ?? [];
        const columns = messages.filter(
          (m) =>
            m.compareGroupId === compareGroupId &&
            m.role === 'assistant' &&
            !m.isSynthesized &&
            m.content.trim().length > 0
        );
        if (columns.length < 2) return;

        set({ synthesizingGroupId: compareGroupId });

        try {
          const res = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              compareGroupId,
              synthesize: true,
              stream: true,
              synthesizerModelId: get().orchestratorModel,
              orchestratorModelId: get().orchestratorModel,
              columnResponses: columns.map((c) => ({
                modelId: c.modelId ?? 'unknown',
                content: c.content,
              })),
            }),
          });

          if (!res.ok) {
            throw new Error(`Synthesis failed (${res.status})`);
          }

          const contentType = res.headers.get('content-type') ?? '';
          if (contentType.includes('text/event-stream') && res.body) {
            const reader = res.body.getReader();
            const parser = createSseEventParser<CompareSSEEvent>();
            let synthMessageId: string | null = null;
            const synthCoalescer = createStreamCoalescer((batched) => {
              if (!synthMessageId) return;
              const chunk = batched[synthMessageId];
              if (!chunk) return;
              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [threadId]: (prev.messagesByThread[threadId] ?? []).map((m) =>
                    m.id === synthMessageId
                      ? { ...m, content: m.content + chunk }
                      : m
                  ),
                },
              }));
            });

            while (true) {
              const { done, value } = await reader.read();
              const events = done
                ? parser.flush()
                : value
                  ? parser.push(value)
                  : [];
              for (const ev of events) {
                if (ev.type === 'synthesize-meta') {
                  synthMessageId = ev.messageId;
                  const placeholder: UnifiedMessage = {
                    id: ev.messageId,
                    threadId,
                    role: 'assistant',
                    content: '',
                    modelId: ev.modelId,
                    compareGroupId,
                    isSynthesized: true,
                    attachments: [],
                    citations: columns[0]?.citations ?? [],
                    tokenUsage: null,
                    createdAt: new Date().toISOString(),
                  };
                  set((prev) => ({
                    messagesByThread: {
                      ...prev.messagesByThread,
                      [threadId]: [
                        ...(prev.messagesByThread[threadId] ?? []),
                        placeholder,
                      ],
                    },
                  }));
                } else if (ev.type === 'synthesize-delta' && synthMessageId) {
                  synthCoalescer.push(synthMessageId, ev.text);
                } else if (ev.type === 'synthesize-done') {
                  synthCoalescer.flush();
                  const u = ev.tokenUsage;
                  get().addSessionUsage(
                    u.promptTokens + u.completionTokens,
                    u.estimatedCostUsd,
                    {
                      modelId: ev.modelId,
                      inputTokens: u.promptTokens,
                      outputTokens: u.completionTokens,
                    }
                  );
                  set((prev) => ({
                    messagesByThread: {
                      ...prev.messagesByThread,
                      [threadId]: (prev.messagesByThread[threadId] ?? []).map(
                        (m) =>
                          m.id === ev.messageId
                            ? { ...m, tokenUsage: u, modelId: ev.modelId }
                            : m
                      ),
                    },
                  }));
                } else if (ev.type === 'synthesize-error') {
                  synthCoalescer.flush();
                  throw new Error(ev.message);
                }
              }
              if (done) {
                synthCoalescer.flush();
                break;
              }
            }
          } else {
            const data = (await res.json()) as {
              message?: {
                id: string;
                modelId: string;
                content: string;
                isSynthesized: boolean;
                tokenUsage?: {
                  promptTokens: number;
                  completionTokens: number;
                  estimatedCostUsd: number;
                };
              };
            };

            if (data.message) {
              const synthMessage: UnifiedMessage = {
                id: data.message.id,
                threadId,
                role: 'assistant',
                content: data.message.content,
                modelId: data.message.modelId,
                compareGroupId,
                isSynthesized: true,
                attachments: [],
                citations: columns[0]?.citations ?? [],
                tokenUsage: data.message.tokenUsage ?? null,
                createdAt: new Date().toISOString(),
              };

              if (data.message.tokenUsage) {
                const u = data.message.tokenUsage;
                get().addSessionUsage(
                  u.promptTokens + u.completionTokens,
                  u.estimatedCostUsd,
                  {
                    modelId: data.message.modelId,
                    inputTokens: u.promptTokens,
                    outputTokens: u.completionTokens,
                  }
                );
              }

              set((prev) => ({
                messagesByThread: {
                  ...prev.messagesByThread,
                  [threadId]: [
                    ...(prev.messagesByThread[threadId] ?? []),
                    synthMessage,
                  ],
                },
              }));
            }
          }
        } catch (err) {
          set({
            lastErrorMessage:
              err instanceof Error ? err.message : 'Failed to synthesize',
          });
        } finally {
          set({ synthesizingGroupId: null });
        }
      },

      regenerateMessage: async (threadId, assistantMessageId, targetModelId) => {
        const normalizedModelId = resolveActiveModelId(targetModelId);
        const messages = get().messagesByThread[threadId] ?? [];
        const targetIndex = messages.findIndex(
          (m) => m.id === assistantMessageId
        );
        if (targetIndex === -1) return;

        const targetAssistant = messages[targetIndex];
        const truncated = messages.slice(0, targetIndex);
        const currentSlice = messages.slice(targetIndex);
        const anchorId = targetAssistant.branchAnchorId ?? targetAssistant.id;
        const taggedCurrentSlice = currentSlice.map((m, sliceIdx) =>
          sliceIdx === 0 ? { ...m, branchAnchorId: anchorId } : m
        );
        const existingRecord = get().branchesByThread?.[threadId]?.[anchorId];
        const priorBranches = existingRecord
          ? existingRecord.branches.map((branch, bIdx) =>
              bIdx === existingRecord.activeIndex ? taggedCurrentSlice : branch
            )
          : [taggedCurrentSlice];
        const nextActiveIndex = priorBranches.length;

        const lastUser = [...truncated]
          .reverse()
          .find((m) => m.role === 'user');
        if (!lastUser) return;

        set((prev) => ({
          activeModel: normalizedModelId,
          threads: prev.threads.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  activeModel: normalizedModelId,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
          messagesByThread: {
            ...prev.messagesByThread,
            [threadId]: truncated,
          },
          branchesByThread: {
            ...(prev.branchesByThread ?? {}),
            [threadId]: {
              ...(prev.branchesByThread?.[threadId] ?? {}),
              [anchorId]: {
                anchorId,
                branches: [...priorBranches, []],
                activeIndex: nextActiveIndex,
              },
            },
          },
        }));

        fetch('/api/threads', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: threadId,
            activeModel: normalizedModelId,
          }),
        }).catch(() => {});

        await get().sendChatMessage({
          threadId,
          content: lastUser.content,
          attachments: lastUser.attachments,
          modelIdOverride: normalizedModelId,
          branchAnchorId: anchorId,
          branchTargetRole: 'assistant',
          historyOverride: truncated.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        });
      },

      dismissFallbackNotice: () => set({ lastFallbackNotice: null }),
      dismissError: () =>
        set({ lastErrorMessage: null, lastErrorRawDetails: null }),
    }),
    {
      name: 'looma-workspace-store',
      version: 2,
      migrate: migrateWorkspaceStoreState,
      storage: createJSONStorage(() => createSafeLocalStorage()),
      onRehydrateStorage: () => (rehydrated) => {
        if (!rehydrated) return;
        const safeNum = (v: unknown) =>
          typeof v === 'number' && Number.isFinite(v) ? v : 0;

        rehydrated.activeModel = resolveActiveModelId(
          rehydrated.activeModel || DEFAULT_MODEL_ID
        );
        rehydrated.orchestratorModel = resolveActiveModelId(
          rehydrated.orchestratorModel || DEFAULT_ORCHESTRATOR_MODEL_ID
        );
        rehydrated.compareModels = Array.isArray(rehydrated.compareModels)
          ? Array.from(
              new Set(rehydrated.compareModels.map(resolveActiveModelId))
            )
          : [...DEFAULT_COMPARE_MODELS];
        if (rehydrated.compareModels.length < 2) {
          rehydrated.compareModels = [...DEFAULT_COMPARE_MODELS];
        }
        rehydrated.threads = Array.isArray(rehydrated.threads)
          ? rehydrated.threads.map((t) => ({
              ...t,
              activeModel: resolveActiveModelId(
                t.activeModel || DEFAULT_MODEL_ID
              ),
            }))
          : [];
        rehydrated.workspaces =
          Array.isArray(rehydrated.workspaces) &&
          rehydrated.workspaces.length > 0
            ? rehydrated.workspaces
            : DEFAULT_WORKSPACES;
        rehydrated.sessionTokens = safeNum(rehydrated.sessionTokens);
        rehydrated.sessionInputTokens = safeNum(rehydrated.sessionInputTokens);
        rehydrated.sessionOutputTokens = safeNum(
          rehydrated.sessionOutputTokens
        );
        rehydrated.sessionCostUsd = safeNum(rehydrated.sessionCostUsd);
        rehydrated.sessionUsageByModel =
          rehydrated.sessionUsageByModel &&
          typeof rehydrated.sessionUsageByModel === 'object'
            ? rehydrated.sessionUsageByModel
            : {};
        rehydrated.branchesByThread =
          rehydrated.branchesByThread &&
          typeof rehydrated.branchesByThread === 'object'
            ? rehydrated.branchesByThread
            : {};
        rehydrated.pinnedContextByThread =
          rehydrated.pinnedContextByThread &&
          typeof rehydrated.pinnedContextByThread === 'object'
            ? rehydrated.pinnedContextByThread
            : {};
        rehydrated.modelParams =
          rehydrated.modelParams &&
          typeof rehydrated.modelParams === 'object'
            ? { ...DEFAULT_MODEL_PARAMS, ...rehydrated.modelParams }
            : DEFAULT_MODEL_PARAMS;
        rehydrated.favoriteModels = Array.isArray(rehydrated.favoriteModels)
          ? rehydrated.favoriteModels.map(resolveActiveModelId)
          : ['gemini-4-hydrogen', 'gemini-3.5-flash'];
        rehydrated.recentModels = Array.isArray(rehydrated.recentModels)
          ? rehydrated.recentModels.map(resolveActiveModelId)
          : [];
        rehydrated.promptHistory = Array.isArray(rehydrated.promptHistory)
          ? rehydrated.promptHistory.slice(-50)
          : [];
        rehydrated.routingPolicy =
          rehydrated.routingPolicy === 'fastest' ||
          rehydrated.routingPolicy === 'cheapest' ||
          rehydrated.routingPolicy === 'privacy_first'
            ? rehydrated.routingPolicy
            : 'best_quality';
        rehydrated.routingLogs = Array.isArray(rehydrated.routingLogs)
          ? rehydrated.routingLogs.slice(0, 80)
          : [];
        rehydrated.savedCompareLineups =
          Array.isArray(rehydrated.savedCompareLineups) &&
          rehydrated.savedCompareLineups.length > 0
            ? rehydrated.savedCompareLineups
            : DEFAULT_COMPARE_LINEUPS;
        rehydrated.compareVotes =
          rehydrated.compareVotes &&
          typeof rehydrated.compareVotes === 'object'
            ? rehydrated.compareVotes
            : {};
        rehydrated.compareBlindByGroup =
          rehydrated.compareBlindByGroup &&
          typeof rehydrated.compareBlindByGroup === 'object'
            ? rehydrated.compareBlindByGroup
            : {};
        rehydrated.compareJudgeByGroup =
          rehydrated.compareJudgeByGroup &&
          typeof rehydrated.compareJudgeByGroup === 'object'
            ? rehydrated.compareJudgeByGroup
            : {};
        rehydrated.sessionCachedTokens = safeNum(rehydrated.sessionCachedTokens);
        rehydrated.usageEvents = Array.isArray(rehydrated.usageEvents)
          ? rehydrated.usageEvents.slice(0, 200)
          : [];
        rehydrated.budgetCapUsd =
          typeof rehydrated.budgetCapUsd === 'number' &&
          Number.isFinite(rehydrated.budgetCapUsd) &&
          rehydrated.budgetCapUsd > 0
            ? rehydrated.budgetCapUsd
            : null;
        rehydrated.leftRailWidthPx =
          typeof rehydrated.leftRailWidthPx === 'number' &&
          Number.isFinite(rehydrated.leftRailWidthPx)
            ? Math.min(420, Math.max(220, Math.round(rehydrated.leftRailWidthPx)))
            : 264;
        rehydrated.trashedThreads = Array.isArray(rehydrated.trashedThreads)
          ? rehydrated.trashedThreads
          : [];
        rehydrated.promptPresets =
          Array.isArray(rehydrated.promptPresets) &&
          rehydrated.promptPresets.length > 0
            ? rehydrated.promptPresets
            : DEFAULT_PROMPT_PRESETS;
        rehydrated.recentPaletteIds = Array.isArray(rehydrated.recentPaletteIds)
          ? rehydrated.recentPaletteIds.slice(0, 8)
          : [];
        rehydrated.privacyMode = Boolean(rehydrated.privacyMode);
        rehydrated.setupChecklistDismissed = Boolean(
          rehydrated.setupChecklistDismissed
        );
      },
      partialize: (state) => {
        const sanitizedMessages: Record<string, UnifiedMessage[]> = {};
        if (!state.privacyMode) {
          for (const [threadId, msgs] of Object.entries(state.messagesByThread)) {
            sanitizedMessages[threadId] = msgs.map((m) => ({
              ...m,
              attachments: m.attachments.map((att) => ({
                name: att.name,
                type: att.type,
                storagePath: att.storagePath,
                size: att.size,
                kind: att.kind,
                chunkCount: att.chunkCount,
              })),
            }));
          }
        }

        return {
          activeModel: state.activeModel,
          orchestratorModel: state.orchestratorModel,
          compareModels: state.compareModels,
          mode: state.mode,
          isLeftRailCollapsed: state.isLeftRailCollapsed,
          leftRailWidthPx: state.leftRailWidthPx,
          isCanvasOpen: state.isCanvasOpen,
          tavilyEnabled: state.tavilyEnabled,
          activeWorkspaceId: state.activeWorkspaceId,
          workspaces: state.workspaces,
          hasCompletedOnboarding: state.hasCompletedOnboarding,
          setupChecklistDismissed: state.setupChecklistDismissed,
          ambientMotion: state.ambientMotion,
          reducedMotionOverride: state.reducedMotionOverride,
          privacyMode: state.privacyMode,
          demoPreviewMode: state.demoPreviewMode,
          budgetCapUsd: state.budgetCapUsd,
          dailyBudgetCapUsd: state.dailyBudgetCapUsd,
          workspaceBudgetCaps: state.workspaceBudgetCaps,
          studioMode: state.studioMode,
          usageEvents: state.usageEvents,
          recentPaletteIds: state.recentPaletteIds,
          promptPresets: state.promptPresets,
          drafts: state.privacyMode ? {} : state.drafts,
          threads: state.privacyMode ? [] : state.threads,
          trashedThreads: state.privacyMode ? [] : state.trashedThreads,
          messagesByThread: state.privacyMode ? {} : sanitizedMessages,
          branchesByThread: state.privacyMode ? {} : state.branchesByThread,
          handoffByThread: state.privacyMode ? {} : state.handoffByThread,
          pinnedContextByThread: state.privacyMode
            ? {}
            : state.pinnedContextByThread,
          modelParams: state.modelParams,
          favoriteModels: state.favoriteModels,
          recentModels: state.recentModels,
          promptHistory: state.privacyMode ? [] : state.promptHistory,
          routingPolicy: state.routingPolicy,
          routingLogs: state.privacyMode ? [] : state.routingLogs,
          savedCompareLineups: state.savedCompareLineups,
          compareVotes: state.privacyMode ? {} : state.compareVotes,
          compareBlindByGroup: state.privacyMode
            ? {}
            : state.compareBlindByGroup,
          compareJudgeByGroup: state.privacyMode
            ? {}
            : state.compareJudgeByGroup,
          artifactsById: state.privacyMode ? {} : state.artifactsById,
          activeArtifactId: state.privacyMode ? null : state.activeArtifactId,
          studioItems: state.privacyMode ? [] : state.studioItems,
        };
      },
    }
  )
);

const crossTabChannel = getPrefsBroadcastChannel();
if (crossTabChannel) {
  crossTabChannel.onmessage = (event: MessageEvent) => {
    const payload = event.data as {
      type?: string;
      patch?: {
        routingPolicy?: RoutingPolicy;
        privacyMode?: boolean;
        budgetCapUsd?: number | null;
        dailyBudgetCapUsd?: number | null;
        onboardingCompleted?: boolean;
        ambientMotion?: boolean;
        reducedMotionOverride?: boolean;
      };
    } | null;
    if (!payload || payload.type !== 'prefs_updated' || !payload.patch) return;
    const { patch } = payload;
    useWorkspaceStore.setState((prev) => ({
      routingPolicy: patch.routingPolicy ?? prev.routingPolicy,
      privacyMode:
        typeof patch.privacyMode === 'boolean'
          ? patch.privacyMode
          : prev.privacyMode,
      budgetCapUsd:
        patch.budgetCapUsd !== undefined
          ? patch.budgetCapUsd
          : prev.budgetCapUsd,
      dailyBudgetCapUsd:
        patch.dailyBudgetCapUsd !== undefined
          ? patch.dailyBudgetCapUsd
          : prev.dailyBudgetCapUsd,
      hasCompletedOnboarding:
        typeof patch.onboardingCompleted === 'boolean'
          ? patch.onboardingCompleted
          : prev.hasCompletedOnboarding,
      ambientMotion:
        typeof patch.ambientMotion === 'boolean'
          ? patch.ambientMotion
          : prev.ambientMotion,
      reducedMotionOverride:
        typeof patch.reducedMotionOverride === 'boolean'
          ? patch.reducedMotionOverride
          : prev.reducedMotionOverride,
    }));
  };
}
