'use client';

import {
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowUp,
  FileText,
  Globe,
  ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Slash,
  Sparkles,
  Square,
  UploadCloud,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { getModelById } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { AttachmentRef } from '@/types/ai';
import { SlashCommandMenu } from './SlashCommandMenu';

interface QueuedFileItem {
  file: File;
  uploaded?: AttachmentRef;
}

export function UnifiedComposerSkeleton() {
  return (
    <div
      data-testid="unified-composer-skeleton"
      className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-card p-3 shadow-sm"
    >
      <Skeleton className="h-12 w-full rounded-lg" />
      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Skeleton className="h-7 w-7 rounded-md" />
          <Skeleton className="h-7 w-24 rounded-full" />
          <Skeleton className="h-7 w-7 rounded-md" />
        </div>
        <Skeleton className="h-8 w-8 rounded-lg" />
      </div>
    </div>
  );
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
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [queuedItems, setQueuedItems] = useState<QueuedFileItem[]>([]);

  const {
    activeModel,
    compareModels,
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
    createThread,
    sendChatMessage,
    sendCompareMessage,
    stopStreaming,
  } = useWorkspaceStore();

  if (isLoading) {
    return <UnifiedComposerSkeleton />;
  }

  const value = drafts[threadKey] ?? '';
  const showSlashMenu = value.startsWith('/') && !value.includes(' ');
  const activeModelDef = getModelById(activeModel);
  const isStreaming =
    streamingThreadId !== null && streamingThreadId === threadKey;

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
    const trimmed = value.trim();
    if (!trimmed && queuedItems.length === 0) return;

    const itemsSnapshot = queuedItems;
    clearDraft(threadKey);
    setQueuedItems([]);

    if (onSendMessage) {
      onSendMessage({
        content: trimmed,
        files: itemsSnapshot.map((i) => i.file),
        tavilyEnabled,
        modelId: activeModel,
      });
      return;
    }

    const effectiveContent = trimmed || 'Analyze the attached file(s).';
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

    if (mode === 'compare') {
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
    <div className="relative mx-auto w-full max-w-3xl">
      {showSlashMenu && <SlashCommandMenu onSelect={handleSelectSlash} />}

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'relative rounded-2xl border bg-card p-3 shadow-sm transition-all focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/20',
          isDragging ? 'border-primary ring-2 ring-primary/30' : 'border-border'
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
          onChange={(e) => setDraft(threadKey, e.target.value)}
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

        <div className="mt-2 flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1.5">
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
              <Paperclip className="size-4 text-muted-foreground" />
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
              <Globe className="size-3.5" />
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
              <Slash className="size-3.5 text-muted-foreground" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() =>
                toast.info('Voice dictation hooks into Slice 4 multimodal')
              }
              aria-label="Voice input"
              title="Voice input"
            >
              <Mic className="size-4 text-muted-foreground" />
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:inline-flex">
              <Sparkles className="size-3 text-primary" />
              {mode === 'compare'
                ? `${compareModels.length} Arena Models`
                : activeModelDef?.name ?? activeModel}
            </span>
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
