'use client';

import { toast } from 'sonner';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import type { MediaGenerationTask } from '@/lib/ai/kling';
import {
  DEFAULT_COMPARE_MODELS,
  DEFAULT_MODEL_ID,
  getModelById,
} from '@/lib/ai/registry';
import type {
  AttachmentRef,
  ChatSSEEvent,
  CitationRef,
  CompareSSEEvent,
  ErrorFallbackInfo,
  HandoffLedger,
  UnifiedArtifact,
  UnifiedMessage,
} from '@/types/ai';
import type { ArtifactType, ThreadMode } from '@/types/database';

export interface WorkspaceThread {
  id: string;
  workspaceId: string;
  title: string;
  activeModel: string;
  mode: ThreadMode;
  updatedAt: string;
}

export interface WorkspaceState {
  activeModel: string;
  compareModels: string[];
  mode: ThreadMode;
  isLeftRailCollapsed: boolean;
  isMobileRailOpen: boolean;
  isCanvasOpen: boolean;
  tavilyEnabled: boolean;
  activeWorkspaceId: string;
  activeThreadId: string | null;
  drafts: Record<string, string>;
  sessionTokens: number;
  sessionCostUsd: number;
  hasCompletedOnboarding: boolean;

  // Chat, Compare & Handoff state
  threads: WorkspaceThread[];
  messagesByThread: Record<string, UnifiedMessage[]>;
  handoffByThread: Record<string, HandoffLedger>;
  streamingThreadId: string | null;
  synthesizingGroupId: string | null;
  lastFallbackNotice: ErrorFallbackInfo | null;
  lastErrorMessage: string | null;
  activeAbortController: AbortController | null;

  // Living Canvas & Studio state
  artifactsById: Record<string, UnifiedArtifact>;
  activeArtifactId: string | null;
  studioItems: MediaGenerationTask[];

  setActiveModel: (modelId: string) => void;
  toggleCompareModel: (modelId: string) => void;
  setMode: (mode: ThreadMode) => void;
  toggleLeftRail: () => void;
  setLeftRailCollapsed: (collapsed: boolean) => void;
  setMobileRailOpen: (open: boolean) => void;
  toggleCanvas: () => void;
  setCanvasOpen: (open: boolean) => void;
  toggleTavily: () => void;
  setTavilyEnabled: (enabled: boolean) => void;
  setActiveWorkspaceId: (workspaceId: string) => void;
  setActiveThreadId: (threadId: string | null) => void;
  setDraft: (threadKey: string, text: string) => void;
  clearDraft: (threadKey: string) => void;
  addSessionUsage: (tokens: number, costUsd: number) => void;
  resetSessionUsage: () => void;
  markOnboardingCompleted: () => void;

  openOrCreateArtifact: (params: {
    threadId?: string;
    title: string;
    artifactType: ArtifactType;
    language?: string | null;
    content?: string | null;
    mediaUrl?: string | null;
    promptNote?: string | null;
  }) => string;
  setActiveArtifactId: (artifactId: string | null) => void;
  appendArtifactVersion: (
    artifactId: string,
    params: { content: string; promptNote?: string }
  ) => void;
  selectArtifactVersion: (artifactId: string, versionNumber: number) => void;
  restoreArtifactVersion: (artifactId: string, versionNumber: number) => void;
  setArtifactGoogleDocUrl: (artifactId: string, url: string) => void;
  upsertStudioItem: (task: MediaGenerationTask) => void;

  createThread: (params?: {
    id?: string;
    title?: string;
    modelId?: string;
  }) => string;
  switchModelWithHandoff: (nextModelId: string) => Promise<void>;
  sendChatMessage: (params: {
    threadId?: string | null;
    content: string;
    attachments?: AttachmentRef[];
    modelIdOverride?: string;
    historyOverride?: Array<{
      role: 'user' | 'assistant' | 'system';
      content: string;
    }>;
  }) => Promise<string>;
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

  if (!resolvedThreadId || resolvedThreadId === 'new') {
    resolvedThreadId = get().createThread({
      title: params.title,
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
          title: params.title.slice(0, 60),
          activeModel: params.modelId,
          mode: params.mode,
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
              title:
                t.title === 'New Conversation'
                  ? params.title.slice(0, 60)
                  : t.title,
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
      compareModels: [...DEFAULT_COMPARE_MODELS],
      mode: 'chat',
      isLeftRailCollapsed: false,
      isMobileRailOpen: false,
      isCanvasOpen: false,
      tavilyEnabled: false,
      activeWorkspaceId: 'ws-general',
      activeThreadId: null,
      drafts: {},
      sessionTokens: 0,
      sessionCostUsd: 0,
      hasCompletedOnboarding: false,

      threads: [],
      messagesByThread: {},
      handoffByThread: {},
      streamingThreadId: null,
      synthesizingGroupId: null,
      lastFallbackNotice: null,
      lastErrorMessage: null,
      activeAbortController: null,

      artifactsById: {},
      activeArtifactId: null,
      studioItems: [],

      setActiveModel: (modelId) => set({ activeModel: modelId }),

      toggleCompareModel: (modelId) =>
        set((state) => {
          const exists = state.compareModels.includes(modelId);
          if (exists) {
            if (state.compareModels.length <= 2) return state;
            return {
              compareModels: state.compareModels.filter((id) => id !== modelId),
            };
          }
          if (state.compareModels.length >= 3) {
            return {
              compareModels: [...state.compareModels.slice(1), modelId],
            };
          }
          return {
            compareModels: [...state.compareModels, modelId],
          };
        }),

      setMode: (mode) => set({ mode }),

      toggleLeftRail: () =>
        set((state) => ({ isLeftRailCollapsed: !state.isLeftRailCollapsed })),

      setLeftRailCollapsed: (collapsed) =>
        set({ isLeftRailCollapsed: collapsed }),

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

      addSessionUsage: (tokens, costUsd) =>
        set((state) => ({
          sessionTokens: state.sessionTokens + tokens,
          sessionCostUsd: state.sessionCostUsd + costUsd,
        })),

      resetSessionUsage: () => set({ sessionTokens: 0, sessionCostUsd: 0 }),

      markOnboardingCompleted: () => set({ hasCompletedOnboarding: true }),

      openOrCreateArtifact: (params) => {
        const id = generateClientUuid();
        const now = new Date().toISOString();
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

        return id;
      },

      setActiveArtifactId: (artifactId) => set({ activeArtifactId: artifactId }),

      appendArtifactVersion: (artifactId, { content, promptNote }) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          const nextVersion = existing.currentVersion + 1;
          const now = new Date().toISOString();

          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                currentVersion: nextVersion,
                selectedVersion: nextVersion,
                content,
                updatedAt: now,
                versions: [
                  ...existing.versions,
                  {
                    versionNumber: nextVersion,
                    content,
                    mediaUrl: existing.mediaUrl,
                    promptNote: promptNote ?? `Refinement v${nextVersion}`,
                    createdAt: now,
                  },
                ],
              },
            },
          };
        }),

      selectArtifactVersion: (artifactId, versionNumber) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          const snapshot = existing.versions.find(
            (v) => v.versionNumber === versionNumber
          );
          if (!snapshot) return prev;

          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                selectedVersion: versionNumber,
                content: snapshot.content,
                mediaUrl: snapshot.mediaUrl,
              },
            },
          };
        }),

      restoreArtifactVersion: (artifactId, versionNumber) =>
        set((prev) => {
          const existing = prev.artifactsById[artifactId];
          if (!existing) return prev;
          const snapshot = existing.versions.find(
            (v) => v.versionNumber === versionNumber
          );
          if (!snapshot) return prev;

          const nextVersion = existing.currentVersion + 1;
          const now = new Date().toISOString();

          return {
            artifactsById: {
              ...prev.artifactsById,
              [artifactId]: {
                ...existing,
                currentVersion: nextVersion,
                selectedVersion: nextVersion,
                content: snapshot.content,
                mediaUrl: snapshot.mediaUrl,
                updatedAt: now,
                versions: [
                  ...existing.versions,
                  {
                    versionNumber: nextVersion,
                    content: snapshot.content,
                    mediaUrl: snapshot.mediaUrl,
                    promptNote: `Restored from v${versionNumber}`,
                    createdAt: now,
                  },
                ],
              },
            },
          };
        }),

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
          const exists = prev.studioItems.some(
            (item) => item.taskId === task.taskId
          );
          return {
            studioItems: exists
              ? prev.studioItems.map((item) =>
                  item.taskId === task.taskId ? task : item
                )
              : [task, ...prev.studioItems],
          };
        }),

      createThread: (params) => {
        const state = get();
        const id = params?.id ?? generateClientUuid();
        const modelId = params?.modelId ?? state.activeModel;
        const now = new Date().toISOString();
        const newThread: WorkspaceThread = {
          id,
          workspaceId: state.activeWorkspaceId,
          title: params?.title?.trim().slice(0, 60) || 'New Conversation',
          activeModel: modelId,
          mode: state.mode,
          updatedAt: now,
        };

        set((prev) => ({
          activeThreadId: id,
          threads: [newThread, ...prev.threads.filter((t) => t.id !== id)],
        }));

        return id;
      },

      switchModelWithHandoff: async (nextModelId) => {
        const state = get();
        const previousModelId = state.activeModel;
        if (previousModelId === nextModelId) return;

        set({ activeModel: nextModelId });

        const threadId = state.activeThreadId;
        if (!threadId) return;

        const messages = state.messagesByThread[threadId] ?? [];
        set((prev) => ({
          threads: prev.threads.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  activeModel: nextModelId,
                  updatedAt: new Date().toISOString(),
                }
              : t
          ),
        }));

        if (messages.length === 0) return;

        try {
          const res = await fetch('/api/handoff', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              threadId,
              previousModelId,
              nextModelId,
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
            const modelName = getModelById(nextModelId)?.name ?? nextModelId;
            toast.success(`Context handoff synced for ${modelName}`);
          }
        } catch {
          // Non-fatal
        }
      },

      stopStreaming: () => {
        const controller = get().activeAbortController;
        if (controller) {
          controller.abort();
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

        const priorMessages = get().messagesByThread[resolvedThreadId] ?? [];
        const userMessageId = generateClientUuid();
        const assistantMessageId = generateClientUuid();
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

        const assistantMsg: UnifiedMessage = {
          id: assistantMessageId,
          threadId: resolvedThreadId,
          role: 'assistant',
          content: '',
          modelId: targetModelId,
          attachments: [],
          citations: [],
          createdAt: now,
        };

        const abortController = new AbortController();

        set((prev) => ({
          streamingThreadId: resolvedThreadId,
          activeAbortController: abortController,
          lastErrorMessage: null,
          lastFallbackNotice: null,
          messagesByThread: {
            ...prev.messagesByThread,
            [resolvedThreadId]: historyOverride
              ? [...priorMessages, assistantMsg]
              : [...priorMessages, userMsg, assistantMsg],
          },
        }));

        const payloadMessages = historyOverride
          ? historyOverride
          : [...priorMessages, userMsg].map((m) => ({
              role: m.role,
              content: m.content,
            }));

        let accumulatedText = '';

        try {
          const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortController.signal,
            body: JSON.stringify({
              threadId: resolvedThreadId,
              workspaceId: get().activeWorkspaceId,
              modelId: targetModelId,
              messages: payloadMessages,
              attachments,
              tavilyEnabled: get().tavilyEnabled,
              handoffSummary: get().handoffByThread[resolvedThreadId] ?? null,
            }),
          });

          if (!response.ok || !response.body) {
            const errPayload = (await response
              .json()
              .catch(() => ({}))) as { error?: string };
            throw new Error(
              errPayload.error || `Chat request failed (${response.status})`
            );
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              const line = frame
                .split('\n')
                .find((l) => l.startsWith('data: '));
              if (!line) continue;

              const event = JSON.parse(line.slice(6)) as ChatSSEEvent;
              if (event.type === 'meta') {
                const fallbackInfo = event.fallbackUsed
                  ? {
                      requestedModelId: event.requestedModelId,
                      resolvedModelId: event.modelId,
                      reason:
                        event.fallbackReason ??
                        'Primary provider failed or rate-limited',
                    }
                  : null;

                set((prev) => ({
                  lastFallbackNotice: fallbackInfo,
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [resolvedThreadId]: (
                      prev.messagesByThread[resolvedThreadId] ?? []
                    ).map((m) =>
                      m.id === assistantMessageId
                        ? { ...m, modelId: event.modelId, fallbackInfo }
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
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [resolvedThreadId]: (
                      prev.messagesByThread[resolvedThreadId] ?? []
                    ).map((m) =>
                      m.id === assistantMessageId
                        ? { ...m, content: m.content + event.text }
                        : m
                    ),
                  },
                }));
              } else if (event.type === 'usage') {
                set((prev) => ({
                  sessionTokens:
                    prev.sessionTokens +
                    event.usage.promptTokens +
                    event.usage.completionTokens,
                  sessionCostUsd:
                    prev.sessionCostUsd + event.usage.estimatedCostUsd,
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
                set({ lastErrorMessage: event.message });
              } else if (event.type === 'done') {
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
              }
            }
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            // Clean abort by user
          } else {
            const msg =
              err instanceof Error ? err.message : 'Streaming failed';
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

      sendCompareMessage: async ({ threadId, content, attachments = [] }) => {
        const trimmed = content.trim();
        if (!trimmed) return threadId ?? '';

        const state = get();
        if (state.activeAbortController) {
          state.activeAbortController.abort();
        }

        const models =
          state.compareModels.length >= 2
            ? state.compareModels.slice(0, 3)
            : [...DEFAULT_COMPARE_MODELS];
        const resolvedThreadId = ensureThreadInStore(get, set, {
          threadId,
          title: trimmed,
          modelId: models[0],
          mode: 'compare',
        });

        const compareGroupId = generateClientUuid();
        const priorMessages = get().messagesByThread[resolvedThreadId] ?? [];
        const now = new Date().toISOString();

        const userMsg: UnifiedMessage = {
          id: generateClientUuid(),
          threadId: resolvedThreadId,
          role: 'user',
          content: trimmed,
          modelId: null,
          compareGroupId,
          attachments,
          citations: [],
          createdAt: now,
        };

        const columnMessageIds = new Map<string, string>();
        const columnPlaceholders: UnifiedMessage[] = models.map((modelId) => {
          const id = generateClientUuid();
          columnMessageIds.set(modelId, id);
          return {
            id,
            threadId: resolvedThreadId,
            role: 'assistant',
            content: '',
            modelId,
            compareGroupId,
            attachments: [],
            citations: [],
            createdAt: now,
          };
        });

        const abortController = new AbortController();

        set((prev) => ({
          streamingThreadId: resolvedThreadId,
          activeAbortController: abortController,
          lastErrorMessage: null,
          lastFallbackNotice: null,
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
          const response = await fetch('/api/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: abortController.signal,
            body: JSON.stringify({
              threadId: resolvedThreadId,
              workspaceId: get().activeWorkspaceId,
              models,
              compareGroupId,
              messages: [...priorMessages, userMsg]
                .filter((m) => !m.isSynthesized)
                .map((m) => ({
                  role: m.role,
                  content: m.content,
                })),
              attachments,
              tavilyEnabled: get().tavilyEnabled,
              handoffSummary: get().handoffByThread[resolvedThreadId] ?? null,
            }),
          });

          if (!response.ok || !response.body) {
            const errPayload = (await response
              .json()
              .catch(() => ({}))) as { error?: string };
            throw new Error(
              errPayload.error || `Compare request failed (${response.status})`
            );
          }

          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let sharedCitations: CitationRef[] = [];

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';

            for (const frame of frames) {
              const line = frame
                .split('\n')
                .find((l) => l.startsWith('data: '));
              if (!line) continue;

              const event = JSON.parse(line.slice(6)) as CompareSSEEvent;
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
                if (!targetId) continue;
                const fallbackInfo = event.fallbackUsed
                  ? {
                      requestedModelId: event.requestedModelId,
                      resolvedModelId: event.modelId,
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
                        ? { ...m, fallbackInfo, citations: sharedCitations }
                        : m
                    ),
                  },
                }));
              } else if (event.type === 'column-delta') {
                const targetId = columnMessageIds.get(event.modelId);
                if (!targetId) continue;
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [resolvedThreadId]: (
                      prev.messagesByThread[resolvedThreadId] ?? []
                    ).map((m) =>
                      m.id === targetId
                        ? { ...m, content: m.content + event.text }
                        : m
                    ),
                  },
                }));
              } else if (event.type === 'column-usage') {
                const targetId = columnMessageIds.get(event.modelId);
                if (!targetId) continue;
                set((prev) => ({
                  sessionTokens:
                    prev.sessionTokens +
                    event.usage.promptTokens +
                    event.usage.completionTokens,
                  sessionCostUsd:
                    prev.sessionCostUsd + event.usage.estimatedCostUsd,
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
                const targetId = columnMessageIds.get(event.modelId);
                if (!targetId) continue;
                set((prev) => ({
                  messagesByThread: {
                    ...prev.messagesByThread,
                    [resolvedThreadId]: (
                      prev.messagesByThread[resolvedThreadId] ?? []
                    ).map((m) =>
                      m.id === targetId
                        ? { ...m, content: `Error: ${event.message}` }
                        : m
                    ),
                  },
                }));
              }
            }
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
              synthesizerModelId: get().activeModel,
              columnResponses: columns.map((c) => ({
                modelId: c.modelId ?? 'unknown',
                content: c.content,
              })),
            }),
          });

          if (!res.ok) {
            throw new Error(`Synthesis failed (${res.status})`);
          }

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

            set((prev) => ({
              sessionTokens:
                prev.sessionTokens +
                (data.message?.tokenUsage
                  ? data.message.tokenUsage.promptTokens +
                    data.message.tokenUsage.completionTokens
                  : 0),
              messagesByThread: {
                ...prev.messagesByThread,
                [threadId]: [
                  ...(prev.messagesByThread[threadId] ?? []),
                  synthMessage,
                ],
              },
            }));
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
        const messages = get().messagesByThread[threadId] ?? [];
        const targetIndex = messages.findIndex(
          (m) => m.id === assistantMessageId
        );
        if (targetIndex === -1) return;

        const truncated = messages.slice(0, targetIndex);
        const lastUser = [...truncated]
          .reverse()
          .find((m) => m.role === 'user');
        if (!lastUser) return;

        set((prev) => ({
          activeModel: targetModelId,
          messagesByThread: {
            ...prev.messagesByThread,
            [threadId]: truncated,
          },
        }));

        await get().sendChatMessage({
          threadId,
          content: lastUser.content,
          attachments: lastUser.attachments,
          modelIdOverride: targetModelId,
          historyOverride: truncated.map((m) => ({
            role: m.role,
            content: m.content,
          })),
        });
      },

      dismissFallbackNotice: () => set({ lastFallbackNotice: null }),
      dismissError: () => set({ lastErrorMessage: null }),
    }),
    {
      name: 'looma-workspace-store',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => {
        const sanitizedMessages: Record<string, UnifiedMessage[]> = {};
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

        return {
          activeModel: state.activeModel,
          compareModels: state.compareModels,
          mode: state.mode,
          isLeftRailCollapsed: state.isLeftRailCollapsed,
          isCanvasOpen: state.isCanvasOpen,
          tavilyEnabled: state.tavilyEnabled,
          activeWorkspaceId: state.activeWorkspaceId,
          hasCompletedOnboarding: state.hasCompletedOnboarding,
          drafts: state.drafts,
          threads: state.threads,
          messagesByThread: sanitizedMessages,
          handoffByThread: state.handoffByThread,
          artifactsById: state.artifactsById,
          activeArtifactId: state.activeArtifactId,
          studioItems: state.studioItems,
        };
      },
    }
  )
);
