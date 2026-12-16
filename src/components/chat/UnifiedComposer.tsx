'use client';

import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  FileText,
  Globe,
  ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Slash,
  Square,
  Undo2,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
import {
  DEFAULT_MODEL_ID,
  getModelById,
  getModelsByMode,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import { getStreamingBufferText, subscribeStreamingBuffer } from '@/lib/ai/streaming-bus';
import { cn, middleTruncateFilename } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { LoomaMark } from '@/components/shell/LoomaMark';
import {
  extractTemplateVariables,
  PresetVariablesModal,
} from '@/components/shell/PresetVariablesModal';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type {
  AttachmentRef,
  ModelDefinition,
  PromptPresetItem,
} from '@/types/ai';
import { ContextParamsDrawer } from './ContextParamsDrawer';
import {
  getFilteredSlashCommands,
  SlashCommandMenu,
} from './SlashCommandMenu';

interface QueuedFileItem {
  file: File;
  previewUrl?: string;
  uploaded?: AttachmentRef;
  useFullDocument?: boolean;
}

function getDraftStorageKey(threadKey: string): string {
  return `looma-draft:${threadKey}`;
}

function generateClientThreadId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `thread-${Date.now()}`;
}

function readStoredDraft(threadKey: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(getDraftStorageKey(threadKey)) ?? '';
  } catch {
    return '';
  }
}

function writeStoredDraft(threadKey: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getDraftStorageKey(threadKey);
    if (value) {
      window.localStorage.setItem(key, value);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota errors
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstanceLike;

const MENTION_ALIASES: Record<string, string> = {
  gemini: 'gemini-4-hydrogen',
  hydrogen: 'gemini-4-hydrogen',
  flash: 'gemini-3.5-flash',
  lite: 'gemini-3.5-flash-lite',
  auto: 'auto',
};

export function resolveMentionModelOverride(
  rawText: string,
  models: ModelDefinition[]
): { modelIdOverride?: string; cleanedContent: string } {
  const match = /(?:^|\s)@([a-z0-9._/-]+)\b/i.exec(rawText);
  if (!match) {
    return { cleanedContent: rawText };
  }

  const rawToken = match[1].toLowerCase();
  const aliasId = MENTION_ALIASES[rawToken];
  const matched =
    (aliasId ? models.find((m) => m.id === aliasId) : undefined) ??
    models.find((m) => m.id.toLowerCase() === rawToken) ??
    models.find(
      (m) =>
        !m.isAutoRoute &&
        (m.name.toLowerCase().includes(rawToken) ||
          m.id.toLowerCase().includes(rawToken))
    );

  if (!matched) {
    return { cleanedContent: rawText };
  }

  const cleaned = rawText
    .replace(match[0], match[0].startsWith(' ') ? ' ' : '')
    .replace(/^\s+/, '')
    .trim();

  return {
    modelIdOverride: matched.id,
    cleanedContent: cleaned || rawText,
  };
}

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const emptySubscribe = () => () => {};

export function UnifiedComposerSkeleton() {
  return (
    <div
      data-testid="unified-composer-skeleton"
      className="mx-auto w-full max-w-3xl rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3.5"
    >
      <div className="space-y-2.5 px-1 py-1.5">
        <Skeleton className="h-4 w-3/4 rounded-md bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
        <Skeleton className="h-4 w-1/2 rounded-md bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
      </div>
      <div className="mt-3 flex items-center justify-between border-t border-[var(--border-hairline)] pt-2.5">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-7 rounded-md bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
          <Skeleton className="h-7 w-24 rounded-full bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
          <Skeleton className="h-7 w-7 rounded-md bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
          <Skeleton className="h-7 w-7 rounded-md bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-28 rounded-full bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
          <Skeleton className="h-8 w-8 rounded-lg bg-black/[0.08] animate-pulse dark:bg-white/[0.08]" />
        </div>
      </div>
    </div>
  );
}

function UnifiedComposerImpl({
  threadKey = 'new',
  isLoading = false,
  onSendMessage,
}: {
  threadKey?: string;
  isLoading?: boolean;
  onSendMessage?: (payload: {
    content: string;
    files: File[];
    tavilyEnabled: boolean;
    modelId: string;
  }) => void;
}) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const draftRef = useRef<string>('');
  const unsentDraftRef = useRef<string>('');
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleHandleRef = useRef<number | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [queuedItems, setQueuedItems] = useState<QueuedFileItem[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const voiceSupported = useSyncExternalStore(
    emptySubscribe,
    () => Boolean(getSpeechRecognitionConstructor()),
    () => false
  );
  const [preEnhanceDraft, setPreEnhanceDraft] = useState<string | null>(null);
  const [pendingEnhancement, setPendingEnhancement] = useState<{
    before: string;
    after: string;
  } | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);
  const [historyCursor, setHistoryCursor] = useState(-1);
  const [variablePreset, setVariablePreset] =
    useState<PromptPresetItem | null>(null);

  const persistedDraft = useWorkspaceStore((s) => s.drafts[threadKey] ?? '');
  const isStreaming = useWorkspaceStore(
    (s) => s.streamingThreadId !== null && s.streamingThreadId === threadKey
  );

  const {
    activeModel,
    orchestratorModel,
    compareModels,
    customModels,
    liveFetchedModels,
    mode,
    tavilyEnabled,
    demoPreviewMode,
    pinnedContextByThread,
    promptHistory,
    promptPresets,
    setDraft,
    clearDraft,
    toggleTavily,
    setTavilyEnabled,
    setMode,
    setCanvasOpen,
    switchModelWithHandoff,
    toggleCompareModel,
    createThread,
    sendChatMessage,
    sendCompareMessage,
    stopStreaming,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      orchestratorModel: s.orchestratorModel,
      compareModels: s.compareModels,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      mode: s.mode,
      tavilyEnabled: s.tavilyEnabled,
      demoPreviewMode: s.demoPreviewMode,
      pinnedContextByThread: s.pinnedContextByThread,
      promptHistory: s.promptHistory,
      promptPresets: s.promptPresets,
      setDraft: s.setDraft,
      clearDraft: s.clearDraft,
      toggleTavily: s.toggleTavily,
      setTavilyEnabled: s.setTavilyEnabled,
      setMode: s.setMode,
      setCanvasOpen: s.setCanvasOpen,
      switchModelWithHandoff: s.switchModelWithHandoff,
      toggleCompareModel: s.toggleCompareModel,
      createThread: s.createThread,
      sendChatMessage: s.sendChatMessage,
      sendCompareMessage: s.sendCompareMessage,
      stopStreaming: s.stopStreaming,
    }))
  );

  const [localDraft, setLocalDraft] = useState(
    () => persistedDraft || readStoredDraft(threadKey)
  );
  const [prevPersisted, setPrevPersisted] = useState(persistedDraft);
  const [lastSelfCommitted, setLastSelfCommitted] = useState(persistedDraft);
  const [prevThreadKey, setPrevThreadKey] = useState(threadKey);

  if (threadKey !== prevThreadKey) {
    setPrevThreadKey(threadKey);
    const restored = persistedDraft || readStoredDraft(threadKey);
    setLocalDraft(restored);
    setPrevPersisted(persistedDraft);
    setLastSelfCommitted(persistedDraft);
  } else if (persistedDraft !== prevPersisted) {
    setPrevPersisted(persistedDraft);
    if (persistedDraft !== lastSelfCommitted) {
      setLocalDraft(persistedDraft);
      setLastSelfCommitted(persistedDraft);
    }
  }

  const value = localDraft;

  const cancelPendingDraftSync = useCallback(() => {
    if (syncTimerRef.current !== null) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (
      idleHandleRef.current !== null &&
      typeof window !== 'undefined' &&
      'cancelIdleCallback' in window
    ) {
      (window as Window & { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(
        idleHandleRef.current
      );
      idleHandleRef.current = null;
    }
  }, []);

  const scheduleDraftSync = (nextText: string) => {
    cancelPendingDraftSync();
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      const commit = () => {
        setLastSelfCommitted(nextText);
        setDraft(threadKey, nextText);
      };
      if (
        typeof window !== 'undefined' &&
        'requestIdleCallback' in window
      ) {
        idleHandleRef.current = (
          window as Window & {
            requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number;
          }
        ).requestIdleCallback(
          () => {
            idleHandleRef.current = null;
            commit();
          },
          { timeout: 150 }
        );
      } else {
        commit();
      }
    }, 220);
  };

  const commitDraftImmediately = (nextText: string) => {
    cancelPendingDraftSync();
    writeStoredDraft(threadKey, nextText);
    setLocalDraft(nextText);
    setLastSelfCommitted(nextText);
    setDraft(threadKey, nextText);
  };

  useEffect(() => {
    draftRef.current = value;
  }, [value]);

  useEffect(() => {
    return () => {
      cancelPendingDraftSync();
      recognitionRef.current?.abort();
    };
  }, [cancelPendingDraftSync]);

  const resolvedActiveModel = resolveActiveModelId(
    activeModel || DEFAULT_MODEL_ID
  );
  const activeModelDef = getModelById(
    resolvedActiveModel,
    customModels,
    liveFetchedModels
  );
  const composerModels = useMemo(
    () =>
      getModelsByMode('chat', customModels, liveFetchedModels).filter(
        (m) => !(mode === 'compare' && m.isAutoRoute)
      ),
    [customModels, liveFetchedModels, mode]
  );

  const mentionMatch = useMemo(
    () => /(?:^|\s)@([a-z0-9._/-]*)$/i.exec(value),
    [value]
  );
  const showSlashMenu =
    value.startsWith('/') && !value.includes(' ') && !mentionMatch;
  const filteredSlashCommands = useMemo(() => {
    if (!showSlashMenu) return [];
    const customCmds = (promptPresets ?? []).map((p) => ({
      cmd: p.command,
      hint: p.title,
    }));
    return getFilteredSlashCommands(value, customCmds);
  }, [showSlashMenu, value, promptPresets]);

  const filteredMentionModels = useMemo(() => {
    if (!mentionMatch) return [];
    const q = mentionMatch[1].toLowerCase();
    return composerModels
      .filter((m) => !m.isAutoRoute)
      .filter(
        (m) =>
          !q ||
          m.id.toLowerCase().includes(q) ||
          m.name.toLowerCase().includes(q) ||
          m.provider.toLowerCase().includes(q)
      )
      .slice(0, 7);
  }, [mentionMatch, composerModels]);
  const showMentionMenu = Boolean(
    !mentionDismissed &&
      mentionMatch &&
      filteredMentionModels.length > 0 &&
      !showSlashMenu
  );

  const resolvedInlineMention = useMemo(
    () => resolveMentionModelOverride(value, composerModels),
    [value, composerModels]
  );
  const effectiveSubmissionModelDef = resolvedInlineMention.modelIdOverride
    ? getModelById(
        resolvedInlineMention.modelIdOverride,
        customModels,
        liveFetchedModels
      ) ?? activeModelDef
    : activeModelDef;

  // Per-model capability validation (images / vision + PDF)
  const capabilityWarning = useMemo(() => {
    if (queuedItems.length === 0) return null;
    const hasImages = queuedItems.some((item) =>
      item.file.type.startsWith('image/')
    );
    const hasPdfs = queuedItems.some(
      (item) =>
        item.file.type === 'application/pdf' ||
        item.file.name.toLowerCase().endsWith('.pdf')
    );
    if (hasImages || hasPdfs) {
      if (mode === 'compare' && hasImages) {
        const nonVisionCompare = compareModels
          .map((id) => getModelById(id, customModels, liveFetchedModels))
          .filter((m) => m && !m.supportsVision);
        if (nonVisionCompare.length > 0) {
          return {
            message: `${nonVisionCompare.map((m) => m!.name).join(', ')} does not support image attachments.`,
            fixModelId: 'gemini-4-hydrogen',
          };
        }
      } else if (mode !== 'compare' && effectiveSubmissionModelDef) {
        const noVision = !effectiveSubmissionModelDef.supportsVision;
        const noPdfVision =
          noVision ||
          effectiveSubmissionModelDef.provider === 'openrouter' ||
          effectiveSubmissionModelDef.provider === 'groq' ||
          effectiveSubmissionModelDef.provider === 'mistral' ||
          effectiveSubmissionModelDef.provider === 'cohere' ||
          effectiveSubmissionModelDef.provider === 'custom';
        if (hasImages && hasPdfs && noVision) {
          return {
            message: `${effectiveSubmissionModelDef.name} does not support image or native PDF inputs. Switch to a multimodal model or remove unsupported attachments.`,
            fixModelId: 'gemini-4-hydrogen',
          };
        }
        if (hasImages && noVision) {
          return {
            message: `${effectiveSubmissionModelDef.name} does not support image inputs. Switch to a vision-capable model or remove image attachments.`,
            fixModelId: 'gemini-4-hydrogen',
          };
        }
        if (hasPdfs && noPdfVision) {
          return {
            message: `${effectiveSubmissionModelDef.name} does not support native PDF multimodal vision (text RAG will be used). Switch to Gemini 4 Hydrogen for full PDF vision.`,
            fixModelId: 'gemini-4-hydrogen',
          };
        }
      }
    }
    return null;
  }, [
    queuedItems,
    mode,
    compareModels,
    customModels,
    liveFetchedModels,
    effectiveSubmissionModelDef,
  ]);

  const threadMessages = useWorkspaceStore(
    (s) => s.messagesByThread[threadKey]
  );
  const activeStreamingMsgId = useMemo(() => {
    if (!isStreaming || !threadMessages || threadMessages.length === 0) {
      return null;
    }
    const last = threadMessages[threadMessages.length - 1];
    return last?.role === 'assistant' ? last.id : null;
  }, [isStreaming, threadMessages]);

  const subscribeStreamingChars = useCallback(
    (onStoreChange: () => void) => {
      if (!activeStreamingMsgId) return () => {};
      return subscribeStreamingBuffer(activeStreamingMsgId, onStoreChange);
    },
    [activeStreamingMsgId]
  );
  const liveStreamingChars = useSyncExternalStore(
    subscribeStreamingChars,
    () =>
      activeStreamingMsgId
        ? (getStreamingBufferText(activeStreamingMsgId)?.length ?? 0)
        : 0,
    () => 0
  );

  // Live draft + pinned + thread + streaming token estimate vs context limit
  const historyTokens = useMemo(() => {
    if (!threadMessages || threadMessages.length === 0) return 0;
    return threadMessages.reduce((acc, m) => {
      if (m.tokenUsage) {
        return acc + m.tokenUsage.promptTokens + m.tokenUsage.completionTokens;
      }
      const attTokens = (m.attachments ?? []).reduce(
        (sum, att) => sum + Math.max(250, (att.chunkCount ?? 0) * 320),
        0
      );
      return acc + Math.max(4, Math.ceil(m.content.length / 4)) + attTokens;
    }, 0);
  }, [threadMessages]);

  const tokenEstimate = useMemo(() => {
    const draftTokens = value.trim() ? Math.max(1, Math.ceil(value.length / 4)) : 0;
    const attachmentTokens = queuedItems.length * 250;
    const streamingTokens =
      liveStreamingChars > 0 ? Math.ceil(liveStreamingChars / 4) : 0;
    const pins = pinnedContextByThread[threadKey] ?? [];
    const pinTokens = pins.reduce(
      (acc, p) => acc + Math.max(4, Math.ceil((p.title.length + p.content.length) / 4)),
      0
    );
    const totalProjected =
      draftTokens + attachmentTokens + historyTokens + streamingTokens + pinTokens;
    const windowSize = Math.max(
      4096,
      effectiveSubmissionModelDef?.contextWindow ?? 128_000
    );
    const ratio = totalProjected / windowSize;
    const rawPct = ratio * 100;
    const pctLabel =
      totalProjected === 0
        ? '0%'
        : rawPct < 1
          ? '<1%'
          : `${Math.min(100, Math.round(rawPct))}%`;
    return {
      draftTokens,
      totalProjected,
      windowSize,
      pct: Math.min(100, Math.round(rawPct)),
      pctLabel,
      isNearLimit: ratio >= 0.75,
      isOverLimit: ratio >= 0.95,
    };
  }, [
    value,
    queuedItems.length,
    historyTokens,
    liveStreamingChars,
    pinnedContextByThread,
    threadKey,
    effectiveSubmissionModelDef?.contextWindow,
  ]);

  if (isLoading) {
    return <UnifiedComposerSkeleton />;
  }

  const toggleVoiceDictation = () => {
    setSpeechError(null);
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setInterimTranscript('');
      return;
    }

    const SpeechCtor = getSpeechRecognitionConstructor();
    if (!SpeechCtor) {
      setSpeechError(
        'Voice dictation requires a browser with Web Speech API support (Chrome, Edge, or Safari).'
      );
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalText = '';
        let interimText = '';

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalText += transcript;
          } else {
            interimText += transcript;
          }
        }

        if (finalText.trim()) {
          const current = draftRef.current;
          const separator =
            current && !current.endsWith(' ') && !current.endsWith('\n')
              ? ' '
              : '';
          commitDraftImmediately(`${current}${separator}${finalText.trim()}`);
        }
        setInterimTranscript(interimText.trim());
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (event.error === 'not-allowed') {
          setSpeechError(
            'Microphone access was denied. Enable microphone permission in your browser settings and try again.'
          );
        } else if (event.error === 'no-speech') {
          setSpeechError("We didn't hear any speech. Try speaking closer to your microphone.");
        } else if (event.error === 'audio-capture') {
          setSpeechError("No microphone was found. Check your audio input device and try again.");
        } else if (event.error === 'network') {
          setSpeechError('Voice dictation lost its connection. Check your internet and try again.');
        } else if (event.error !== 'aborted') {
          setSpeechError('Voice dictation stopped unexpectedly. Please try again.');
        }
        setIsListening(false);
        setInterimTranscript('');
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimTranscript('');
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setSpeechError(
        "Couldn't start voice dictation. Check your microphone permissions and try again."
      );
      setIsListening(false);
    }
  };

  const handleMagicEnhance = async () => {
    const draft = value.trim();
    if (!draft || isEnhancing) return;
    const snapshot = value;
    setIsEnhancing(true);

    try {
      const res = await fetch('/api/enhance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: snapshot,
          orchestratorModelId: orchestratorModel,
          fallbackModelId: resolvedActiveModel,
          demoPreviewMode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        enhancedPrompt?: string;
        code?: string;
        message?: string;
        error?: string;
      };
      if (res.ok && data.enhancedPrompt?.trim()) {
        setPendingEnhancement({
          before: snapshot,
          after: data.enhancedPrompt.trim(),
        });
        return;
      }
      const friendly = toUserFriendlyError({
        code: data.code,
        status: res.status,
        message: data.message || data.error || 'KEY_MISSING',
      });
      toast.error(friendly.title, {
        description: friendly.description,
      });
    } catch (err) {
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, {
        description: friendly.description,
      });
    } finally {
      setIsEnhancing(false);
    }
  };

  const handleAcceptEnhancement = () => {
    if (!pendingEnhancement) return;
    setPreEnhanceDraft(pendingEnhancement.before);
    commitDraftImmediately(pendingEnhancement.after);
    setPendingEnhancement(null);
    toast.success('Prompt enhancement applied');
    textareaRef.current?.focus();
  };

  const handleRejectEnhancement = () => {
    setPendingEnhancement(null);
    textareaRef.current?.focus();
  };

  const handleUndoEnhance = () => {
    if (preEnhanceDraft === null) return;
    commitDraftImmediately(preEnhanceDraft);
    setPreEnhanceDraft(null);
  };

  const uploadFilesToServer = async (
    targetThreadId: string,
    items: QueuedFileItem[]
  ): Promise<AttachmentRef[]> => {
    const pending = items.filter((item) => !item.uploaded);
    const alreadyUploaded = items
      .map((item) => item.uploaded)
      .filter((u): u is AttachmentRef => Boolean(u));

    if (pending.length === 0) return alreadyUploaded;

    const totalPendingBytes = pending.reduce((sum, item) => sum + item.file.size, 0);
    const DIRECT_UPLOAD_THRESHOLD_BYTES = 3.8 * 1024 * 1024;

    setIsUploading(true);
    try {
      if (totalPendingBytes > DIRECT_UPLOAD_THRESHOLD_BYTES) {
        const signRes = await fetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'sign',
            threadId: targetThreadId,
            files: pending.map((item) => ({
              name: item.file.name,
              type: item.file.type || 'application/octet-stream',
              size: item.file.size,
            })),
          }),
        });
        const signData = (await signRes.json()) as {
          ok?: boolean;
          mode?: 'live' | 'mocked';
          error?: string;
          message?: string;
          targets?: Array<{
            name: string;
            type: string;
            size: number;
            storagePath: string;
            signedUrl: string | null;
          }>;
        };

        if (!signRes.ok || !signData.targets) {
          throw new Error(
            signData.message || signData.error || 'Failed to prepare upload'
          );
        }

        if (
          signData.mode === 'live' &&
          signData.targets.every((t) => Boolean(t.signedUrl))
        ) {
          await Promise.all(
            pending.map(async (item, idx) => {
              const target = signData.targets![idx];
              const putRes = await fetch(target.signedUrl!, {
                method: 'PUT',
                headers: {
                  'Content-Type':
                    item.file.type || target.type || 'application/octet-stream',
                },
                body: item.file,
              });
              if (!putRes.ok) {
                throw new Error(
                  `Direct storage upload failed for ${item.file.name} (${putRes.status})`
                );
              }
            })
          );

          const indexRes = await fetch('/api/upload', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'index',
              threadId: targetThreadId,
              files: pending.map((item, idx) => ({
                name: item.file.name,
                type: item.file.type || 'application/octet-stream',
                size: item.file.size,
                storagePath: signData.targets![idx].storagePath,
              })),
            }),
          });
          const indexData = (await indexRes.json()) as {
            ok?: boolean;
            error?: string;
            message?: string;
            attachments?: AttachmentRef[];
          };
          if (!indexRes.ok || !indexData.attachments) {
            throw new Error(
              indexData.message || indexData.error || 'Failed to index uploaded files'
            );
          }
          return [
            ...alreadyUploaded,
            ...indexData.attachments.map((att, idx) => ({
              ...att,
              useFullDocument: Boolean(pending[idx]?.useFullDocument),
            })),
          ];
        }
      }

      const formData = new FormData();
      formData.append('threadId', targetThreadId);
      for (const item of pending) {
        formData.append('files', item.file);
      }

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        message?: string;
        attachments?: AttachmentRef[];
      };

      if (!res.ok || !data.attachments) {
        throw new Error(data.message || data.error || 'Upload failed');
      }

      return [
        ...alreadyUploaded,
        ...data.attachments.map((att, idx) => ({
          ...att,
          useFullDocument: Boolean(pending[idx]?.useFullDocument),
        })),
      ];
    } finally {
      setIsUploading(false);
    }
  };

  const handleFilesSelected = (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const filesArray = Array.from(fileList);
    if (filesArray.length === 0) return;
    const added: QueuedFileItem[] = filesArray.map((file) => {
      let previewUrl: string | undefined;
      if (
        file.type.startsWith('image/') &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function'
      ) {
        try {
          previewUrl = URL.createObjectURL(file);
        } catch {
          previewUrl = undefined;
        }
      }
      return { file, previewUrl };
    });
    setQueuedItems((prev) => [...prev, ...added]);
    toast.success(`Attached ${added.length} file(s)`);
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const pastedFiles: File[] = [];
    if (dt.files && dt.files.length > 0) {
      for (const f of Array.from(dt.files)) {
        pastedFiles.push(f);
      }
    } else if (dt.items && dt.items.length > 0) {
      for (const item of Array.from(dt.items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
    }
    if (pastedFiles.length > 0) {
      e.preventDefault();
      handleFilesSelected(pastedFiles);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    handleFilesSelected(e.dataTransfer.files);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFilesSelected(e.target.files);
    e.target.value = '';
  };

  const handleSelectSlash = (cmd: string) => {
    setSlashIndex(0);
    const matchingPreset = (promptPresets ?? []).find((p) => p.command === cmd);
    if (matchingPreset && !['/compare', '/summarize', '/canvas'].includes(cmd)) {
      if (extractTemplateVariables(matchingPreset.prompt).length > 0) {
        setVariablePreset(matchingPreset);
        return;
      }
      commitDraftImmediately(matchingPreset.prompt);
      setMode(matchingPreset.mode);
      textareaRef.current?.focus();
      return;
    }
    commitDraftImmediately(`${cmd} `);
    if (cmd === '/compare') setMode('compare');
    if (cmd === '/search') setTavilyEnabled(true);
    if (cmd === '/canvas') setCanvasOpen(true);
    textareaRef.current?.focus();
  };

  const handleSelectMention = (model: ModelDefinition) => {
    if (!mentionMatch) return;
    setMentionIndex(0);
    const startIdx =
      mentionMatch.index +
      (mentionMatch[0].startsWith(' ') ? 1 : 0);
    const before = value.slice(0, startIdx);
    const nextText = `${before}@${model.id} `;
    commitDraftImmediately(nextText);
    textareaRef.current?.focus();
  };

  const handleSubmit = async () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setInterimTranscript('');
    }

    const trimmed = value.trim();
    if (!trimmed && queuedItems.length === 0) return;

    const draftSnapshot = value;
    const itemsSnapshot = queuedItems;
    cancelPendingDraftSync();
    writeStoredDraft(threadKey, '');
    setLocalDraft('');
    setLastSelfCommitted('');
    clearDraft(threadKey);
    setPreEnhanceDraft(null);
    setPendingEnhancement(null);
    setHistoryCursor(-1);
    setQueuedItems([]);

    const revokeItemPreviews = () => {
      for (const item of itemsSnapshot) {
        if (item.previewUrl && typeof URL.revokeObjectURL === 'function') {
          try {
            URL.revokeObjectURL(item.previewUrl);
          } catch {
            // ignore
          }
        }
      }
    };

    if (onSendMessage) {
      revokeItemPreviews();
      onSendMessage({
        content: trimmed,
        files: itemsSnapshot.map((i) => i.file),
        tavilyEnabled,
        modelId: resolvedInlineMention.modelIdOverride ?? activeModel,
      });
      return;
    }

    const { modelIdOverride: mentionModelId, cleanedContent } =
      resolveMentionModelOverride(trimmed, composerModels);
    let effectiveContent = cleanedContent || 'Analyze the attached file(s).';
    let forceCompare = mode === 'compare';

    if (effectiveContent.startsWith('/compare')) {
      forceCompare = true;
      setMode('compare');
      effectiveContent =
        effectiveContent.replace(/^\/compare\s*/i, '').trim() ||
        'Compare approaches and tradeoffs concisely.';
    } else if (effectiveContent.startsWith('/summarize')) {
      const rest = effectiveContent.replace(/^\/summarize\s*/i, '').trim();
      effectiveContent = rest
        ? `Create a concise executive summary with key takeaways: ${rest}`
        : 'Create a concise executive summary with bulleted key takeaways of our conversation and any attached documents.';
    } else if (effectiveContent.startsWith('/translate')) {
      const rest = effectiveContent.replace(/^\/translate\s*/i, '').trim();
      effectiveContent = rest
        ? `Translate accurately and naturally, preserving tone and formatting:\n\n${rest}`
        : 'Ask which target language and text you would like translated.';
    } else if (effectiveContent.startsWith('/explain')) {
      const rest = effectiveContent.replace(/^\/explain\s*/i, '').trim();
      effectiveContent = rest
        ? `Explain step-by-step with concrete examples and clear intuition:\n\n${rest}`
        : 'Explain the key concepts in our conversation clearly step-by-step.';
    } else if (effectiveContent.startsWith('/canvas')) {
      setCanvasOpen(true);
    }

    const isNewThread = threadKey === 'new';
    const targetThreadId = isNewThread ? generateClientThreadId() : threadKey;

    // Upload attachments BEFORE creating/navigating to the thread so Safari never aborts in-flight uploads
    let uploadedAttachments: AttachmentRef[] = [];
    if (itemsSnapshot.length > 0) {
      try {
        uploadedAttachments = await uploadFilesToServer(
          targetThreadId,
          itemsSnapshot
        );
        revokeItemPreviews();
      } catch (err) {
        // Restore unsent draft & attached files so upload errors never lose user work
        commitDraftImmediately(draftSnapshot);
        setQueuedItems(itemsSnapshot);
        const friendly = toUserFriendlyError(err);
        toast.error(friendly.title, {
          description:
            friendly.kind === 'network'
              ? 'File upload failed. Try a smaller file or check your internet connection.'
              : friendly.description,
        });
        return;
      }
    }

    const resolvedThreadId = isNewThread
      ? createThread({ id: targetThreadId, title: effectiveContent })
      : threadKey;

    // Kick off message send synchronously so messages + streamingThreadId are in store before route transition
    const sendPromise = forceCompare
      ? sendCompareMessage({
          threadId: resolvedThreadId,
          content: effectiveContent,
          attachments: uploadedAttachments,
        })
      : sendChatMessage({
          threadId: resolvedThreadId,
          content: effectiveContent,
          attachments: uploadedAttachments,
          modelIdOverride: mentionModelId,
        });

    if (isNewThread) {
      router.push(`/c/${resolvedThreadId}`);
    }

    await sendPromise;
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlashMenu && filteredSlashCommands.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => (i + 1) % filteredSlashCommands.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex(
          (i) =>
            (i - 1 + filteredSlashCommands.length) %
            filteredSlashCommands.length
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked =
          filteredSlashCommands[slashIndex] ?? filteredSlashCommands[0];
        if (picked) handleSelectSlash(picked.cmd);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        commitDraftImmediately('');
        return;
      }
    }

    if (showMentionMenu && filteredMentionModels.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % filteredMentionModels.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex(
          (i) =>
            (i - 1 + filteredMentionModels.length) %
            filteredMentionModels.length
        );
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked =
          filteredMentionModels[mentionIndex] ?? filteredMentionModels[0];
        if (picked) handleSelectMention(picked);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionIndex(0);
        setMentionDismissed(true);
        return;
      }
    }

    // Prompt history recall with Up/Down when cursor is at start or recalling
    const historyList = promptHistory ?? [];
    if (historyList.length > 0 && !e.shiftKey) {
      const selStart = e.currentTarget.selectionStart ?? 0;
      const selEnd = e.currentTarget.selectionEnd ?? 0;
      const isAtStart = selStart === 0 && selEnd === 0;
      if (e.key === 'ArrowUp' && (isAtStart || historyCursor >= 0 || !value)) {
        e.preventDefault();
        if (historyCursor === -1) {
          unsentDraftRef.current = value;
        }
        const nextCursor = Math.min(historyList.length - 1, historyCursor + 1);
        setHistoryCursor(nextCursor);
        const recalled = historyList[historyList.length - 1 - nextCursor];
        if (recalled !== undefined) {
          commitDraftImmediately(recalled);
        }
        return;
      }
      if (e.key === 'ArrowDown' && historyCursor >= 0) {
        e.preventDefault();
        const nextCursor = historyCursor - 1;
        setHistoryCursor(nextCursor);
        if (nextCursor < 0) {
          commitDraftImmediately(unsentDraftRef.current);
        } else {
          const recalled = historyList[historyList.length - 1 - nextCursor];
          if (recalled !== undefined) {
            commitDraftImmediately(recalled);
          }
        }
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && !isUploading) {
        void handleSubmit();
      }
    }
  };

  const isSendDisabled =
    isUploading || (!value.trim() && queuedItems.length === 0);

  return (
    <div data-tour="composer" className="relative mx-auto w-full max-w-3xl">
      {showSlashMenu && (
        <SlashCommandMenu
          query={value}
          selectedIndex={slashIndex}
          onSelect={handleSelectSlash}
        />
      )}

      {/* @-Mention Model Switcher Menu */}
      {showMentionMenu && (
        <div
          id="composer-mention-listbox"
          role="listbox"
          aria-label="Mention model"
          className="relative z-40 mb-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 opacity-100 shadow-[var(--shadow-popover,0_12px_36px_-6px_rgba(20,20,19,0.2))]"
        >
          <p className="px-2 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Invoke Model Mid-Thread (@mention)
          </p>
          {filteredMentionModels.map((model, idx) => (
            <button
              id={`composer-mention-option-${idx}`}
              key={model.id}
              type="button"
              role="option"
              aria-selected={idx === mentionIndex}
              onClick={() => handleSelectMention(model)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors',
                idx === mentionIndex
                  ? 'border-[var(--accent-primary)]/40 bg-[var(--bg-subtle)]'
                  : 'border-transparent hover:bg-[var(--bg-subtle)]'
              )}
            >
              <span className="flex items-center gap-2">
                <Image
                  src={model.iconPath}
                  alt={model.provider}
                  width={14}
                  height={14}
                  className="shrink-0"
                />
                <span className="font-medium text-[var(--text-primary)]">
                  @{model.name}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                {model.id}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Before / After Magic Prompt Enhancement Diff Card */}
      {pendingEnhancement && (
        <div
          role="region"
          aria-label="Prompt enhancement diff preview"
          className="mb-2.5 space-y-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 shadow-[0_12px_36px_-6px_rgba(20,20,19,0.18)] dark:shadow-[0_14px_40px_-6px_rgba(0,0,0,0.75)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <Wand2 className="size-3.5 text-[var(--accent-primary)]" />
              <span>Orchestrator Prompt Diff Preview</span>
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={handleRejectEnhancement}
                className="h-7 gap-1 px-2.5 text-xs"
              >
                <X className="size-3" />
                Reject
              </Button>
              <Button
                type="button"
                size="xs"
                onClick={handleAcceptEnhancement}
                className="h-7 gap-1 bg-[var(--accent-primary)] px-2.5 text-xs text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
              >
                <Check className="size-3" />
                Accept
              </Button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5">
              <div className="mb-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-destructive">
                - Before (Original)
              </div>
              <p className="max-h-36 overflow-y-auto whitespace-pre-wrap text-xs text-[var(--text-secondary)]">
                {pendingEnhancement.before}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--status-live)]/35 bg-[var(--status-live)]/5 p-2.5">
              <div className="mb-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-[var(--status-live)]">
                + After (Enhanced)
              </div>
              <p className="max-h-36 overflow-y-auto whitespace-pre-wrap text-xs text-[var(--text-primary)]">
                {pendingEnhancement.after}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Per-Model Capability Warning Banner */}
      {capabilityWarning && (
        <div
          role="alert"
          className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
        >
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span>{capabilityWarning.message}</span>
          </span>
          {mode !== 'compare' && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() =>
                void switchModelWithHandoff(
                  capabilityWarning.fixModelId,
                  threadKey === 'new' ? undefined : threadKey
                )
              }
              className="h-6 border-amber-500/40 bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)]"
            >
              Switch to Gemini 4 Hydrogen
            </Button>
          )}
        </div>
      )}

      {speechError && (
        <div
          role="alert"
          className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
        >
          <span>{speechError}</span>
          <button
            type="button"
            onClick={() => setSpeechError(null)}
            aria-label="Dismiss voice warning"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {isListening && (
        <div
          role="status"
          aria-live="polite"
          className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 px-3 py-1.5 text-xs text-[var(--accent-primary)]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-3.5 items-center gap-0.5" aria-hidden="true">
              <span
                className="studio-voice-bar h-3.5 w-0.5 rounded-full bg-[var(--accent-primary)]"
                style={{ animationDelay: '0ms' }}
              />
              <span
                className="studio-voice-bar h-2 w-0.5 rounded-full bg-[var(--accent-primary)]"
                style={{ animationDelay: '150ms' }}
              />
              <span
                className="studio-voice-bar h-3.5 w-0.5 rounded-full bg-[var(--accent-primary)]"
                style={{ animationDelay: '300ms' }}
              />
              <span
                className="studio-voice-bar h-2.5 w-0.5 rounded-full bg-[var(--accent-primary)]"
                style={{ animationDelay: '450ms' }}
              />
            </div>
            <span className="font-mono text-[11px] font-medium">
              LISTENING
            </span>
            {interimTranscript && (
              <span className="truncate italic text-[var(--text-secondary)]">
                “{interimTranscript}”
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={toggleVoiceDictation}
            className="shrink-0 font-mono text-[11px] font-medium underline"
          >
            STOP
          </button>
        </div>
      )}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'relative isolate rounded-2xl border bg-[var(--bg-surface)] p-3.5 shadow-[0_2px_12px_rgba(20,20,19,0.06)] transition-all focus-within:border-[var(--accent-primary)] focus-within:ring-2 focus-within:ring-[var(--accent-primary)]/20 dark:shadow-[0_4px_20px_rgba(0,0,0,0.45)]',
          isDragging
            ? 'border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary)]/30'
            : 'border-[var(--border-strong)]'
        )}
      >
        {isDragging && (
          <div className="absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-2xl bg-[var(--bg-surface)] text-sm font-medium text-[var(--accent-primary)]">
            <UploadCloud className="size-5" />
            <span>Drop PNG/JPEG/WEBP or PDF/CSV/TXT/MD (max 25 MB)</span>
          </div>
        )}

        {/* Active Mid-Thread @Mention Chip */}
        {resolvedInlineMention.modelIdOverride && (
          <div className="mb-2 flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 px-2 py-0.5 font-medium text-[var(--accent-primary)]">
              <AtSign className="size-3" />
              <span>
                Routing this turn to{' '}
                {effectiveSubmissionModelDef?.name ??
                  resolvedInlineMention.modelIdOverride}
              </span>
            </span>
          </div>
        )}

        {/* Queued Attachment Chips & Image Thumbnails */}
        {queuedItems.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {queuedItems.map((item, idx) => {
              const isImage = item.file.type.startsWith('image/');
              return (
                <span
                  key={`${item.file.name}-${idx}`}
                  title={item.file.name}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1 pr-1.5 pl-2 text-xs text-[var(--text-primary)]"
                >
                  {isImage && item.previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="size-6 shrink-0 rounded border border-[var(--border-hairline)] object-cover"
                    />
                  ) : isImage ? (
                    <ImageIcon className="size-3 shrink-0 text-[var(--accent-primary)]" />
                  ) : (
                    <FileText className="size-3 shrink-0 text-[var(--accent-primary)]" />
                  )}
                  <span className="max-w-[200px] truncate">
                    {middleTruncateFilename(item.file.name, 28)}
                  </span>
                  {!isImage && (
                    <button
                      type="button"
                      aria-pressed={Boolean(item.useFullDocument)}
                      title="Include the entire document in context instead of top-k chunks"
                      onClick={() =>
                        setQueuedItems((prev) =>
                          prev.map((q, i) =>
                            i === idx
                              ? { ...q, useFullDocument: !q.useFullDocument }
                              : q
                          )
                        )
                      }
                      className={cn(
                        'shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors',
                        item.useFullDocument
                          ? 'border-[var(--accent-primary)]/50 bg-[var(--accent-primary)]/15 font-medium text-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      )}
                    >
                      {item.useFullDocument ? 'Full doc ✓' : 'Use full doc'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() => {
                      if (
                        item.previewUrl &&
                        typeof URL.revokeObjectURL === 'function'
                      ) {
                        try {
                          URL.revokeObjectURL(item.previewUrl);
                        } catch {
                          // ignore
                        }
                      }
                      setQueuedItems((prev) => prev.filter((_, i) => i !== idx));
                    }}
                    className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              );
            })}
          </div>
        )}

        <Textarea
          ref={textareaRef}
          value={value}
          onPaste={handlePaste}
          onChange={(e) => {
            const next = e.target.value;
            if (preEnhanceDraft !== null) setPreEnhanceDraft(null);
            if (historyCursor !== -1) setHistoryCursor(-1);
            setSlashIndex(0);
            setMentionIndex(0);
            setMentionDismissed(false);
            writeStoredDraft(threadKey, next);
            setLocalDraft(next);
            scheduleDraftSync(next);
          }}
          aria-controls={
            showSlashMenu
              ? 'composer-slash-listbox'
              : showMentionMenu
                ? 'composer-mention-listbox'
                : undefined
          }
          aria-activedescendant={
            showSlashMenu && filteredSlashCommands.length > 0
              ? `composer-slash-option-${Math.min(slashIndex, filteredSlashCommands.length - 1)}`
              : showMentionMenu && filteredMentionModels.length > 0
                ? `composer-mention-option-${Math.min(mentionIndex, filteredMentionModels.length - 1)}`
                : undefined
          }
          onBlur={() => {
            if (syncTimerRef.current !== null) {
              cancelPendingDraftSync();
              setLastSelfCommitted(value);
              setDraft(threadKey, value);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            mode === 'compare'
              ? `Compare ${compareModels.length} models side-by-side... Type / for commands`
              : `Message ${activeModelDef?.name ?? 'Looma'}... Type / for commands or @ for a model`
          }
          rows={2}
          aria-label="Prompt composer"
          className="min-h-[52px] max-h-44 resize-none border-0 bg-transparent p-1 text-sm text-[var(--text-primary)] shadow-none placeholder:text-[var(--text-muted)] focus-visible:ring-0"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
          <div className="flex flex-wrap items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.csv,.txt,.md,.markdown,.ts,.tsx,.js,.jsx,.py,.json,.sql,.css,.html,.yml,.yaml,.sh,.go,.rs"
              onChange={handleFileChange}
              className="hidden"
              aria-hidden="true"
            />
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label="Attach files"
                    title="Attach images or documents (max 25 MB)"
                    className="size-7 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Paperclip className="size-4" strokeWidth={1.75} />
                  </Button>
                }
              />
              <TooltipContent side="top">
                Attach images, PDF, CSV, or Markdown
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={toggleTavily}
                    aria-pressed={tavilyEnabled}
                    aria-label="Toggle Web Search grounding"
                    className={cn(
                      'h-7 gap-1.5 rounded-full border px-2.5 text-xs transition-colors',
                      tavilyEnabled
                        ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-primary)]/10 font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/15'
                        : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    <Globe className="size-3.5" strokeWidth={1.75} />
                    <span>Web Search</span>
                  </Button>
                }
              />
              <TooltipContent side="top">
                {tavilyEnabled
                  ? 'Disable live Tavily web citations'
                  : 'Enable live Tavily web search'}
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      commitDraftImmediately('/');
                      textareaRef.current?.focus();
                    }}
                    aria-label="Slash commands"
                    title="Slash commands (/)"
                    className="size-7 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <Slash className="size-3.5" strokeWidth={1.75} />
                  </Button>
                }
              />
              <TooltipContent side="top">Insert slash command (/)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => {
                      const next =
                        value && !value.endsWith(' ')
                          ? `${value} @`
                          : `${value}@`;
                      commitDraftImmediately(next);
                      textareaRef.current?.focus();
                    }}
                    aria-label="Mention model"
                    title="Mention model (@)"
                    className="size-7 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <AtSign className="size-3.5" strokeWidth={1.75} />
                  </Button>
                }
              />
              <TooltipContent side="top">
                Mention model mid-thread (@claude, @gemini…)
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant={isListening ? 'destructive' : 'ghost'}
                    size="icon-sm"
                    disabled={!voiceSupported && !isListening}
                    onClick={toggleVoiceDictation}
                    aria-label={
                      !voiceSupported && !isListening
                        ? 'Voice input not supported in this browser'
                        : isListening
                          ? 'Stop voice dictation'
                          : 'Start voice dictation'
                    }
                    title={
                      !voiceSupported && !isListening
                        ? 'Voice input not supported in this browser'
                        : isListening
                          ? 'Stop voice dictation'
                          : 'Dictate prompt (Web Speech API)'
                    }
                    className={cn(
                      'size-7 rounded-md',
                      !isListening &&
                        'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]',
                      !voiceSupported && !isListening && 'cursor-not-allowed opacity-45'
                    )}
                  >
                    {isListening ? (
                      <MicOff className="size-4" strokeWidth={1.75} />
                    ) : (
                      <Mic className="size-4" strokeWidth={1.75} />
                    )}
                  </Button>
                }
              />
              <TooltipContent side="top">
                {!voiceSupported && !isListening
                  ? 'Voice input not supported in this browser'
                  : isListening
                    ? 'Stop voice dictation'
                    : 'Voice dictation'}
              </TooltipContent>
            </Tooltip>

            {preEnhanceDraft !== null ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleUndoEnhance}
                      className="h-7 gap-1 border-[var(--border-hairline)] px-2 text-xs"
                      aria-label="Undo prompt enhancement"
                      title="Undo prompt enhancement"
                    >
                      <Undo2 className="size-3" />
                      <span>Undo</span>
                    </Button>
                  }
                />
                <TooltipContent side="top">
                  Revert prompt to original draft
                </TooltipContent>
              </Tooltip>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span
                      className={cn(
                        'inline-flex',
                        (!value.trim() || isEnhancing) && 'cursor-not-allowed'
                      )}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={!value.trim() || isEnhancing}
                        onClick={() => void handleMagicEnhance()}
                        aria-label="Enhance prompt"
                        title="Enhance prompt structure with diff preview"
                        className="size-7 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                      >
                        {isEnhancing ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="size-3.5" strokeWidth={1.75} />
                        )}
                      </Button>
                    </span>
                  }
                />
                <TooltipContent side="top">
                  {value.trim()
                    ? 'Enhance prompt with Before/After diff'
                    : 'Type a draft first to enhance'}
                </TooltipContent>
              </Tooltip>
            )}

            <ContextParamsDrawer threadId={threadKey} />
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label={`${
                      mode === 'compare'
                        ? `${compareModels.length} Arena Models`
                        : activeModelDef?.name ?? resolvedActiveModel
                    } — Select model in composer`}
                    className="h-7 gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  />
                }
              >
                {activeModelDef?.isAutoRoute || !activeModelDef?.iconPath ? (
                  <LoomaMark className="size-3 text-[var(--accent-primary)]" />
                ) : (
                  <Image
                    src={activeModelDef.iconPath}
                    alt=""
                    width={13}
                    height={13}
                    className="shrink-0"
                  />
                )}
                <span className="max-w-[130px] truncate">
                  {mode === 'compare'
                    ? `${compareModels.length} Arena Models`
                    : activeModelDef?.name ?? resolvedActiveModel}
                </span>
                <ChevronDown className="size-3 opacity-70" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" side="top" className="w-64">
                <DropdownMenuLabel>
                  {mode === 'compare'
                    ? `Toggle Arena Models (${compareModels.length}/4 · Pick up to 4)`
                    : 'Active Chat Model'}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="max-h-64 overflow-y-auto">
                  {composerModels.map((model) => {
                    const isSelected =
                      mode === 'compare'
                        ? compareModels.includes(model.id)
                        : model.id === resolvedActiveModel;
                    const disabledAtCap =
                      mode === 'compare' &&
                      !isSelected &&
                      compareModels.length >= 4;
                    return (
                      <DropdownMenuItem
                        key={model.id}
                        disabled={disabledAtCap}
                        onClick={(e) => {
                          if (mode === 'compare') {
                            e.preventDefault();
                            if (!disabledAtCap) {
                              toggleCompareModel(model.id);
                            }
                          } else {
                            void switchModelWithHandoff(
                              model.id,
                              threadKey === 'new' ? undefined : threadKey
                            );
                          }
                        }}
                        className="flex items-center gap-2 text-xs"
                      >
                        <Image
                          src={model.iconPath}
                          alt={model.provider}
                          width={14}
                          height={14}
                          className="shrink-0"
                        />
                        <span className="flex-1 truncate font-medium">
                          {model.name}
                        </span>
                        {isSelected && (
                          <Check className="size-3.5 text-[var(--accent-primary)]" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            {isStreaming ? (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon-sm"
                      onClick={stopStreaming}
                      aria-label="Stop streaming"
                      title="Stop generating"
                      className="size-8 rounded-lg"
                    >
                      <Square className="size-3.5 fill-current" />
                    </Button>
                  }
                />
                <TooltipContent side="top">Stop generation</TooltipContent>
              </Tooltip>
            ) : (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span
                      className={cn(
                        'inline-flex',
                        isSendDisabled && 'cursor-not-allowed'
                      )}
                    >
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => void handleSubmit()}
                        disabled={isSendDisabled}
                        aria-label="Send message"
                        title={
                          isSendDisabled
                            ? 'Enter a message or attach a file'
                            : 'Send message (Enter)'
                        }
                        className="min-h-[44px] min-w-[44px] gap-1 rounded-lg bg-[var(--accent-primary)] px-2.5 text-[var(--accent-ink)] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-[var(--accent-primary-hover)] disabled:pointer-events-none disabled:cursor-not-allowed disabled:border disabled:border-[var(--border-hairline)] disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)] disabled:opacity-45 disabled:shadow-none sm:h-8 sm:min-h-0 sm:min-w-0"
                      >
                        {isUploading ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <>
                            <ArrowUp className="size-3.5" strokeWidth={2.25} />
                            <span className="font-mono text-[10px] opacity-90">
                              ↵
                            </span>
                          </>
                        )}
                      </Button>
                    </span>
                  }
                />
                <TooltipContent side="top">
                  {isSendDisabled
                    ? 'Enter a prompt or attach a file to send'
                    : 'Send message (Enter)'}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>
      </div>

      {/* Subtle Keyboard Hint & Live Draft Token / Context Warning Bar */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[var(--text-muted)]">
        <span>Enter to send · Shift+Enter for newline · ↑ history</span>
        {(tokenEstimate.draftTokens > 0 || tokenEstimate.totalProjected > 0) && (
          <span
            data-testid="composer-token-meter"
            className={cn(
              'inline-flex items-center gap-1.5 font-mono tabular-nums',
              tokenEstimate.isOverLimit
                ? 'font-semibold text-destructive'
                : tokenEstimate.isNearLimit
                  ? 'font-semibold text-amber-700 dark:text-amber-300'
                  : 'text-[var(--text-muted)]'
            )}
          >
            {(tokenEstimate.isNearLimit || tokenEstimate.isOverLimit) && (
              <AlertTriangle className="size-3 shrink-0" />
            )}
            <span>
              {tokenEstimate.draftTokens > 0
                ? `~${tokenEstimate.draftTokens.toLocaleString()} draft tok · `
                : `~${tokenEstimate.totalProjected.toLocaleString()} tok · `}
              {tokenEstimate.pctLabel} context
              {tokenEstimate.isOverLimit
                ? ' (Near max window — consider Context Handoff)'
                : tokenEstimate.isNearLimit
                  ? ' (Approaching context limit)'
                  : ''}
            </span>
          </span>
        )}
      </div>

      <PresetVariablesModal
        preset={variablePreset}
        onApply={(resolved, p) => {
          commitDraftImmediately(resolved);
          setMode(p.mode);
          textareaRef.current?.focus();
        }}
        onClose={() => setVariablePreset(null)}
      />
    </div>
  );
}

export const UnifiedComposer = memo(UnifiedComposerImpl);
