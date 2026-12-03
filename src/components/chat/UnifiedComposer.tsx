'use client';

import {
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  ArrowUp,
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
  Sparkles,
  Square,
  Undo2,
  UploadCloud,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_MODEL_ID,
  getModelById,
  getModelsByMode,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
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
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { AttachmentRef } from '@/types/ai';
import { SlashCommandMenu } from './SlashCommandMenu';

interface QueuedFileItem {
  file: File;
  uploaded?: AttachmentRef;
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

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function UnifiedComposerSkeleton() {
  return (
    <div
      data-testid="unified-composer-skeleton"
      className="mx-auto w-full max-w-3xl rounded-2xl border border-border/80 bg-card/85 p-3 shadow-sm backdrop-blur-xl"
    >
      <div className="space-y-2.5 px-1 py-1.5">
        <Skeleton className="h-4 w-3/4 rounded-md bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
        <Skeleton className="h-4 w-1/2 rounded-md bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
      </div>
      <div className="mt-3 flex items-center justify-between pt-1">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-7 w-7 rounded-md bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
          <Skeleton className="h-7 w-24 rounded-full bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
          <Skeleton className="h-7 w-7 rounded-md bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
          <Skeleton className="h-7 w-7 rounded-md bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-28 rounded-full bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
          <Skeleton className="h-8 w-8 rounded-lg bg-slate-300/80 dark:bg-slate-700/70 animate-pulse" />
        </div>
      </div>
    </div>
  );
}

export function enhancePromptText(raw: string): string {
  const clean = raw.trim();
  if (!clean) return raw;
  if (clean.includes('**Objective:**') && clean.includes('**Output Format:**')) {
    return clean;
  }
  return [
    `**Objective:** ${clean}`,
    `**Constraints:** Prioritize concrete, accurate details and avoid filler.`,
    `**Output Format:** Provide a crisp summary first, followed by structured steps or clean code where applicable.`,
  ].join('\n\n');
}

export function UnifiedComposer({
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const draftRef = useRef<string>('');

  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [queuedItems, setQueuedItems] = useState<QueuedFileItem[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [preEnhanceDraft, setPreEnhanceDraft] = useState<string | null>(null);

  const {
    activeModel,
    compareModels,
    customModels,
    mode,
    drafts,
    tavilyEnabled,
    streamingThreadId,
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
  } = useWorkspaceStore();

  const value = drafts[threadKey] ?? '';

  useEffect(() => {
    draftRef.current = value;
  }, [value]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
    };
  }, []);

  if (isLoading) {
    return <UnifiedComposerSkeleton />;
  }

  const showSlashMenu = value.startsWith('/') && !value.includes(' ');
  const resolvedActiveModel = resolveActiveModelId(
    activeModel || DEFAULT_MODEL_ID
  );
  const activeModelDef = getModelById(resolvedActiveModel, customModels);
  const composerModels = getModelsByMode('chat', customModels).filter(
    (m) => !(mode === 'compare' && m.isAutoRoute)
  );
  const isStreaming =
    streamingThreadId !== null && streamingThreadId === threadKey;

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
        setSpeechError(null);
      };

      recognition.onresult = (event) => {
        let finalAdded = '';
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalAdded += text;
          } else {
            interim += text;
          }
        }
        setInterimTranscript(interim.trim());
        if (finalAdded.trim()) {
          const current = draftRef.current;
          const spacer = current && !/\s$/.test(current) ? ' ' : '';
          setDraft(threadKey, `${current}${spacer}${finalAdded.trim()}`);
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setSpeechError(
            'Microphone access was denied. Enable microphone permission in browser settings.'
          );
        } else if (event.error !== 'aborted') {
          setSpeechError(`Voice dictation stopped (${event.error}).`);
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
    } catch (err) {
      setSpeechError(
        err instanceof Error ? err.message : 'Unable to start voice dictation.'
      );
      setIsListening(false);
    }
  };

  const handleMagicEnhance = () => {
    if (!value.trim()) return;
    setPreEnhanceDraft(value);
    setDraft(threadKey, enhancePromptText(value));
    toast.success('Prompt structured for higher-precision output');
  };

  const handleUndoEnhance = () => {
    if (preEnhanceDraft === null) return;
    setDraft(threadKey, preEnhanceDraft);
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

    const formData = new FormData();
    formData.append('threadId', targetThreadId);
    for (const item of pending) {
      formData.append('files', item.file);
    }

    setIsUploading(true);
    try {
      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        attachments?: AttachmentRef[];
      };

      if (!res.ok || !data.attachments) {
        throw new Error(data.error || 'Upload failed');
      }

      return [...alreadyUploaded, ...data.attachments];
    } finally {
      setIsUploading(false);
    }
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added = Array.from(fileList).map((file) => ({ file }));
    setQueuedItems((prev) => [...prev, ...added]);
    toast.success(`Attached ${added.length} file(s)`);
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
    if (cmd === '/image') {
      clearDraft(threadKey);
      setMode('studio');
      router.push('/studio');
      return;
    }
    setDraft(threadKey, `${cmd} `);
    if (cmd === '/compare') setMode('compare');
    if (cmd === '/search') setTavilyEnabled(true);
    if (cmd === '/canvas') setCanvasOpen(true);
  };

  const handleSubmit = async () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setInterimTranscript('');
    }

    const trimmed = value.trim();
    if (!trimmed && queuedItems.length === 0) return;

    const itemsSnapshot = queuedItems;
    clearDraft(threadKey);
    setPreEnhanceDraft(null);
    setQueuedItems([]);

    if (trimmed.startsWith('/image')) {
      setMode('studio');
      router.push('/studio');
      return;
    }

    if (onSendMessage) {
      onSendMessage({
        content: trimmed,
        files: itemsSnapshot.map((i) => i.file),
        tavilyEnabled,
        modelId: activeModel,
      });
      return;
    }

    let effectiveContent = trimmed || 'Analyze the attached file(s).';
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
    } else if (effectiveContent.startsWith('/canvas')) {
      setCanvasOpen(true);
    }

    const isNewThread = threadKey === 'new';
    const resolvedThreadId = isNewThread
      ? createThread({ title: effectiveContent })
      : threadKey;

    if (isNewThread) {
      router.push(`/c/${resolvedThreadId}`);
    }

    let uploadedAttachments: AttachmentRef[] = [];
    if (itemsSnapshot.length > 0) {
      try {
        uploadedAttachments = await uploadFilesToServer(
          resolvedThreadId,
          itemsSnapshot
        );
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : 'File upload failed'
        );
        return;
      }
    }

    if (forceCompare) {
      await sendCompareMessage({
        threadId: resolvedThreadId,
        content: effectiveContent,
        attachments: uploadedAttachments,
      });
      return;
    }

    await sendChatMessage({
      threadId: resolvedThreadId,
      content: effectiveContent,
      attachments: uploadedAttachments,
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && !isUploading) {
        void handleSubmit();
      }
    }
  };

  return (
    <div
      data-tour="composer"
      className="relative mx-auto w-full max-w-3xl"
    >
      {showSlashMenu && <SlashCommandMenu onSelect={handleSelectSlash} />}

      {speechError && (
        <div
          role="alert"
          className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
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
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500">
          <div className="flex min-w-0 items-center gap-2">
            <span className="size-2 shrink-0 animate-ping rounded-full bg-rose-500" />
            <span className="font-medium">Listening…</span>
            {interimTranscript && (
              <span className="truncate italic text-muted-foreground">
                “{interimTranscript}”
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={toggleVoiceDictation}
            className="shrink-0 font-medium underline"
          >
            Stop
          </button>
        </div>
      )}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'relative rounded-2xl border bg-card/85 p-3 shadow-sm backdrop-blur-xl transition-all focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/20',
          isDragging ? 'border-primary ring-2 ring-primary/30' : 'border-border/80'
        )}
      >
        {isDragging && (
          <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-2xl bg-background/90 text-sm font-medium text-primary backdrop-blur-xs">
            <UploadCloud className="size-5" />
            <span>Drop PNG/JPEG/WEBP or PDF/CSV/TXT/MD (max 25 MB)</span>
          </div>
        )}

        {/* Queued Attachment Chips */}
        {queuedItems.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {queuedItems.map((item, idx) => {
              const isImage = item.file.type.startsWith('image/');
              return (
                <Badge
                  key={`${item.file.name}-${idx}`}
                  variant="secondary"
                  className="gap-1.5 pr-1 text-xs"
                >
                  {isImage ? (
                    <ImageIcon className="size-3 text-primary" />
                  ) : (
                    <FileText className="size-3 text-primary" />
                  )}
                  <span className="max-w-[160px] truncate">
                    {item.file.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() =>
                      setQueuedItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              );
            })}
          </div>
        )}

        <Textarea
          value={value}
          onChange={(e) => {
            if (preEnhanceDraft !== null) setPreEnhanceDraft(null);
            setDraft(threadKey, e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            mode === 'compare'
              ? `Compare ${compareModels.length} models side-by-side... Type / for commands`
              : `Message ${activeModelDef?.name ?? 'Looma'}... Type / for commands`
          }
          rows={2}
          aria-label="Prompt composer"
          className="min-h-[52px] max-h-44 resize-none border-0 bg-transparent p-1 text-sm shadow-none focus-visible:ring-0"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.webp,.pdf,.csv,.txt,.md,.markdown"
              onChange={handleFileChange}
              className="hidden"
              aria-hidden="true"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach files"
              title="Attach images or documents (max 25 MB)"
            >
              <Paperclip
                className="size-4 text-muted-foreground"
                strokeWidth={1.75}
              />
            </Button>

            <Button
              type="button"
              variant={tavilyEnabled ? 'secondary' : 'ghost'}
              size="sm"
              onClick={toggleTavily}
              aria-pressed={tavilyEnabled}
              className={cn(
                'h-7 gap-1.5 rounded-full px-2.5 text-xs',
                tavilyEnabled && 'border border-primary/40 text-primary'
              )}
            >
              <Globe className="size-3.5" strokeWidth={1.75} />
              <span>Web Search</span>
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setDraft(threadKey, '/')}
              aria-label="Slash commands"
              title="Slash commands"
            >
              <Slash
                className="size-3.5 text-muted-foreground"
                strokeWidth={1.75}
              />
            </Button>

            <Button
              type="button"
              variant={isListening ? 'destructive' : 'ghost'}
              size="icon-sm"
              onClick={toggleVoiceDictation}
              aria-label={
                isListening ? 'Stop voice dictation' : 'Start voice dictation'
              }
              title={
                isListening
                  ? 'Stop voice dictation'
                  : 'Dictate prompt (Web Speech API)'
              }
            >
              {isListening ? (
                <MicOff className="size-4" strokeWidth={1.75} />
              ) : (
                <Mic
                  className="size-4 text-muted-foreground"
                  strokeWidth={1.75}
                />
              )}
            </Button>

            {preEnhanceDraft !== null ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleUndoEnhance}
                className="h-7 gap-1 px-2 text-xs"
                title="Undo prompt enhancement"
              >
                <Undo2 className="size-3" />
                <span>Undo</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={!value.trim()}
                onClick={handleMagicEnhance}
                aria-label="Enhance prompt"
                title="Enhance prompt structure"
              >
                <Wand2
                  className="size-3.5 text-muted-foreground"
                  strokeWidth={1.75}
                />
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-label="Select model in composer"
                    className="h-7 gap-1.5 rounded-full border border-border/60 bg-background/60 px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                  />
                }
              >
                <Sparkles className="size-3 text-primary" />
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
                    ? `Toggle Arena Models (${compareModels.length}/3)`
                    : 'Active Chat Model'}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <div className="max-h-64 overflow-y-auto">
                  {composerModels.map((model) => {
                    const isSelected =
                      mode === 'compare'
                        ? compareModels.includes(model.id)
                        : model.id === resolvedActiveModel;
                    return (
                      <DropdownMenuItem
                        key={model.id}
                        onClick={(e) => {
                          if (mode === 'compare') {
                            e.preventDefault();
                            toggleCompareModel(model.id);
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
                          <Check className="size-3.5 text-primary" />
                        )}
                      </DropdownMenuItem>
                    );
                  })}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
            {isStreaming ? (
              <Button
                type="button"
                variant="destructive"
                size="icon-sm"
                onClick={stopStreaming}
                aria-label="Stop streaming"
                title="Stop generating"
                className="rounded-lg"
              >
                <Square className="size-3.5 fill-current" />
              </Button>
            ) : (
              <Button
                type="button"
                size="icon-sm"
                onClick={() => void handleSubmit()}
                disabled={
                  isUploading || (!value.trim() && queuedItems.length === 0)
                }
                aria-label="Send message"
                className="rounded-lg"
              >
                {isUploading ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <ArrowUp className="size-4" />
                )}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
