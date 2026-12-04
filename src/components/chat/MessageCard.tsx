'use client';

import { memo, useEffect, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  ChevronDown,
  Copy,
  FileText,
  ImageIcon,
  Layers,
  Pencil,
  RefreshCw,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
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
import { LoomaMark } from '@/components/shell/LoomaMark';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from './CitationPills';
import { MarkdownRenderer } from './MarkdownRenderer';

function MessageCardImpl({
  message,
  isStreaming = false,
  onRegenerate,
  onEditAndResend,
  onRegenerateById,
  onEditAndResendById,
}: {
  message: UnifiedMessage;
  isStreaming?: boolean;
  onRegenerate?: (targetModelId: string) => void;
  onEditAndResend?: (newContent: string) => void;
  onRegenerateById?: (messageId: string, targetModelId: string) => void;
  onEditAndResendById?: (messageId: string, newContent: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const { customModels, liveFetchedModels, openOrCreateArtifact } =
    useWorkspaceStore(
      useShallow((s) => ({
        customModels: s.customModels,
        liveFetchedModels: s.liveFetchedModels,
        openOrCreateArtifact: s.openOrCreateArtifact,
      }))
    );

  useEffect(() => {
    return () => {
      if (
        isSpeaking &&
        typeof window !== 'undefined' &&
        'speechSynthesis' in window
      ) {
        window.speechSynthesis.cancel();
      }
    };
  }, [isSpeaking]);

  const isUser = message.role === 'user';
  const resolvedMsgModelId = message.modelId
    ? resolveActiveModelId(message.modelId)
    : null;
  const modelDef = resolvedMsgModelId
    ? getModelById(resolvedMsgModelId, customModels, liveFetchedModels)
    : undefined;
  const orchestratorDef = message.orchestratedBy
    ? getModelById(
        resolveActiveModelId(message.orchestratedBy),
        customModels,
        liveFetchedModels
      )
    : undefined;
  const regenerateModels = getModelsByMode(
    'chat',
    customModels,
    liveFetchedModels
  ).filter((m) => !m.isAutoRoute);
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
                className="gap-1 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px]"
              >
                {att.type.startsWith('image/') ? (
                  <ImageIcon className="size-3 text-[var(--accent-primary)]" />
                ) : (
                  <FileText className="size-3 text-[var(--accent-primary)]" />
                )}
                <span>{att.name}</span>
                {att.chunkCount ? (
                  <span className="font-mono text-[10px] tabular-nums opacity-70">
                    ({att.chunkCount} chunks)
                  </span>
                ) : null}
              </Badge>
            ))}
          </div>
        )}

        {isEditing ? (
          <div className="w-full max-w-[85%] space-y-2 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3">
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
                  onEditAndResendById?.(message.id, editDraft);
                }}
                className="h-7 gap-1 bg-[var(--accent-primary)] text-xs text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
              >
                <Send className="size-3" />
                Resend
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex max-w-[82%] items-start gap-2">
            {(onEditAndResend || onEditAndResendById) && (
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
                <Pencil className="size-3.5 text-[var(--text-muted)]" />
              </Button>
            )}
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3 text-sm text-[var(--text-primary)]">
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
    <article className="group w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5 transition-colors">
      {/* Header: Provider Monogram + Model Name + Auto-Route & Telemetry */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {modelDef?.iconPath && !modelDef.isAutoRoute ? (
            <Image
              src={modelDef.iconPath}
              alt={modelDef.provider}
              width={16}
              height={16}
              className="shrink-0"
            />
          ) : (
            <LoomaMark className="size-4 text-[var(--text-primary)]" />
          )}

          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {modelDef?.name ?? message.modelId ?? 'Assistant'}
          </span>

          {message.autoRouted && (
            <span
              title={
                orchestratorDef
                  ? `Routed by Orchestration Layer (${orchestratorDef.name})`
                  : 'Routed by Orchestration Layer'
              }
              className="inline-flex items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
            >
              Orchestrator → {modelDef?.name ?? message.modelId ?? 'Smart'}
            </span>
          )}

          {message.fallbackInfo && (
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 font-mono text-[10px] text-amber-700 dark:text-amber-300"
            >
              Fallback
            </Badge>
          )}

          {isStreaming && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[var(--accent-primary)]">
              <span className="size-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
              STREAMING
            </span>
          )}
        </div>

        {totalTokens > 0 && (
          <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
            {totalTokens.toLocaleString()} tok · $
            {message.tokenUsage!.estimatedCostUsd.toFixed(4)}
          </span>
        )}
      </div>

      {/* Editorial Body */}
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
          {isStreaming && (
            <span
              aria-hidden="true"
              className="ml-1 inline-block h-3.5 w-0.5 animate-pulse align-middle bg-[var(--accent-primary)]"
            />
          )}
        </div>
      ) : (
        <div
          className={cn(
            'text-sm italic text-[var(--text-muted)]',
            isStreaming && 'animate-pulse'
          )}
        >
          {isStreaming ? 'Thinking…' : ''}
        </div>
      )}

      <CitationPills citations={message.citations} />

      {/* Subtle Bottom Action Toolbar */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
        <div className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void handleCopy()}
            disabled={!message.content}
            aria-label="Copy message"
            title="Copy Markdown"
            className="h-7 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            {copied ? (
              <>
                <Check
                  className="size-3"
                  style={{ color: 'var(--status-live)' }}
                />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>Copy</span>
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleToggleSpeech}
            disabled={!message.content}
            aria-label={isSpeaking ? 'Stop reading aloud' : 'Read aloud'}
            title={isSpeaking ? 'Stop reading aloud' : 'Read aloud (TTS)'}
            className="h-7 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            {isSpeaking ? (
              <>
                <Square className="size-3 fill-[var(--accent-primary)] text-[var(--accent-primary)]" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Volume2 className="size-3" />
                <span>Read Aloud</span>
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!message.content}
            onClick={() =>
              openOrCreateArtifact({
                threadId: message.threadId,
                title:
                  message.content
                    .split('\n')[0]
                    ?.replace(/^#+\s*/, '')
                    .slice(0, 48) || 'Markdown Draft',
                artifactType: 'markdown',
                language: 'markdown',
                content: message.content,
                promptNote: 'Sent from chat message',
              })
            }
            aria-label="Send message to Living Canvas"
            title="Send to Canvas"
            className="h-7 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <Layers className="size-3 text-[var(--accent-primary)]" />
            <span>Send to Canvas</span>
          </Button>
        </div>

        {(onRegenerate || onRegenerateById) && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={isStreaming}
                  aria-label="Regenerate with model"
                  className="h-7 gap-1.5 border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-2.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                />
              }
            >
              <RefreshCw className="size-3" />
              <span>Regenerate with…</span>
              <ChevronDown className="size-3 opacity-70" />
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>Regenerate with…</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {regenerateModels.map((model) => (
                <DropdownMenuItem
                  key={model.id}
                  onClick={() => {
                    onRegenerate?.(model.id);
                    onRegenerateById?.(message.id, model.id);
                  }}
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
    </article>
  );
}

export const MessageCard = memo(MessageCardImpl);
