'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  Copy,
  FileText,
  ImageIcon,
  Layers,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  User,
  Volume2,
  X,
} from 'lucide-react';
import {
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
import { Textarea } from '@/components/ui/textarea';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from './CitationPills';
import { MarkdownRenderer } from './MarkdownRenderer';

export function MessageCard({
  message,
  isStreaming = false,
  onRegenerate,
  onEditAndResend,
}: {
  message: UnifiedMessage;
  isStreaming?: boolean;
  onRegenerate?: (targetModelId: string) => void;
  onEditAndResend?: (newContent: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const { customModels, openOrCreateArtifact } = useWorkspaceStore();

  useEffect(() => {
    return () => {
      if (isSpeaking && typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isSpeaking]);

  const isUser = message.role === 'user';
  const resolvedMsgModelId = message.modelId
    ? resolveActiveModelId(message.modelId)
    : null;
  const modelDef = resolvedMsgModelId
    ? getModelById(resolvedMsgModelId, customModels)
    : undefined;
  const regenerateModels = getModelsByMode('chat', customModels).filter(
    (m) => !m.isAutoRoute
  );
  const totalTokens = message.tokenUsage
    ? message.tokenUsage.promptTokens + message.tokenUsage.completionTokens
    : 0;

  const handleCopy = async () => {
    if (!message.content) return;
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleToggleSpeech = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message.content);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  if (isUser) {
    return (
      <div className="group flex flex-col items-end gap-1.5">
        {message.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {message.attachments.map((att, idx) => (
              <Badge
                key={`${att.storagePath}-${idx}`}
                variant="secondary"
                className="gap-1 text-[11px]"
              >
                {att.type.startsWith('image/') ? (
                  <ImageIcon className="size-3 text-primary" />
                ) : (
                  <FileText className="size-3 text-primary" />
                )}
                <span>{att.name}</span>
                {att.chunkCount ? (
                  <span className="font-mono text-[10px] opacity-70">
                    ({att.chunkCount} chunks)
                  </span>
                ) : null}
              </Badge>
            ))}
          </div>
        )}

        {isEditing ? (
          <div className="w-full max-w-[85%] space-y-2 rounded-2xl border border-primary/40 bg-card p-3 shadow-sm">
            <Textarea
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              rows={3}
              className="text-sm"
            />
            <div className="flex justify-end gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditDraft(message.content);
                  setIsEditing(false);
                }}
                className="h-7 gap-1 text-xs"
              >
                <X className="size-3" />
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!editDraft.trim()}
                onClick={() => {
                  setIsEditing(false);
                  onEditAndResend?.(editDraft);
                }}
                className="h-7 gap-1 text-xs"
              >
                <Send className="size-3" />
                Resend
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex max-w-[85%] items-start gap-2">
            {onEditAndResend && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => {
                  setEditDraft(message.content);
                  setIsEditing(true);
                }}
                aria-label="Edit and resend prompt"
                title="Edit & Resend"
                className="mt-2 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
              >
                <Pencil className="size-3.5 text-muted-foreground" />
              </Button>
            )}
            <div className="flex items-start gap-2.5 rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground shadow-xs">
              <User className="mt-0.5 size-4 shrink-0 opacity-80" />
              <div className="whitespace-pre-wrap leading-relaxed">
                {message.content}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <article className="group rounded-2xl border border-border/80 bg-card/85 p-4 shadow-xs backdrop-blur-md transition-colors">
      {/* Header: Model Badge + Fallback + Actions */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {modelDef ? (
            <Image
              src={modelDef.iconPath}
              alt={modelDef.provider}
              width={16}
              height={16}
              className="shrink-0"
            />
          ) : (
            <Sparkles className="size-4 text-primary" />
          )}
          <span className="text-xs font-semibold">
            {message.autoRouted
              ? `Auto-Route → ${modelDef?.name ?? message.modelId ?? 'Smart'}`
              : modelDef?.name ?? message.modelId ?? 'Assistant'}
          </span>

          {message.fallbackInfo && (
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
            >
              Fallback
            </Badge>
          )}

          {isStreaming && (
            <Badge variant="secondary" className="animate-pulse text-[10px]">
              Streaming…
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1">
          {totalTokens > 0 && (
            <span className="mr-1 font-mono text-[11px] text-muted-foreground">
              {totalTokens} tok · $
              {message.tokenUsage!.estimatedCostUsd.toFixed(4)}
            </span>
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => void handleCopy()}
            disabled={!message.content}
            aria-label="Copy message"
            title="Copy Markdown"
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-500" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleToggleSpeech}
            disabled={!message.content}
            aria-label={isSpeaking ? 'Stop reading aloud' : 'Read aloud'}
            title={isSpeaking ? 'Stop reading aloud' : 'Read aloud (TTS)'}
          >
            {isSpeaking ? (
              <Square className="size-3 fill-primary text-primary" />
            ) : (
              <Volume2 className="size-3.5" />
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={!message.content}
            onClick={() =>
              openOrCreateArtifact({
                threadId: message.threadId,
                title:
                  message.content.split('\n')[0]?.replace(/^#+\s*/, '').slice(0, 48) ||
                  'Markdown Draft',
                artifactType: 'markdown',
                language: 'markdown',
                content: message.content,
                promptNote: 'Sent from chat message',
              })
            }
            aria-label="Send message to Living Canvas"
            title="Send to Canvas"
          >
            <Layers className="size-3.5" />
          </Button>

          {onRegenerate && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={isStreaming}
                    aria-label="Regenerate with model"
                    className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                  />
                }
              >
                <RefreshCw className="size-3" />
                <span className="hidden sm:inline">Regenerate with…</span>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Regenerate with…</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {regenerateModels.map((model) => (
                  <DropdownMenuItem
                    key={model.id}
                    onClick={() => onRegenerate(model.id)}
                    className="flex items-center gap-2 text-xs"
                  >
                    <Image
                      src={model.iconPath}
                      alt={model.provider}
                      width={14}
                      height={14}
                    />
                    <span className="flex-1 truncate">{model.name}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Message Body */}
      {message.content ? (
        <div
          className={cn(
            message.isError &&
              'rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive'
          )}
        >
          <MarkdownRenderer
            content={message.content}
            onOpenInCanvas={({ title, artifactType, language, content }) =>
              openOrCreateArtifact({
                threadId: message.threadId,
                title,
                artifactType,
                language,
                content,
                promptNote: `Extracted ${language} snippet`,
              })
            }
          />
        </div>
      ) : (
        <div
          className={cn(
            'text-sm italic text-muted-foreground',
            isStreaming && 'animate-pulse'
          )}
        >
          {isStreaming ? 'Thinking…' : ''}
        </div>
      )}

      <CitationPills citations={message.citations} />
    </article>
  );
}
