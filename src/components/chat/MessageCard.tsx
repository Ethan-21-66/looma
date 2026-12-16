'use client';

import { memo, useEffect, useState } from 'react';
import Image from 'next/image';
import {
  AlertTriangle,
  BookmarkPlus,
  Brain,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  ImageIcon,
  Layers,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import {
  calculateCostUsd,
  DEFAULT_MODEL_ID,
  getModelById,
  getModelsByMode,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import {
  formatFallbackRoutingReason,
  toUserFriendlyError,
} from '@/lib/ai/error-classify';
import { parseThinkingFromContent } from '@/lib/ai/thinking';
import { cn, middleTruncateFilename } from '@/lib/utils';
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { LocalErrorBoundary } from '@/components/shared/LocalErrorBoundary';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from './CitationPills';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ToolCallCards } from './ToolCallCards';

const FEEDBACK_REASONS = [
  'Inaccurate',
  'Incomplete',
  'Wrong tone',
  'Missed constraint',
] as const;

function formatHoverTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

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
  const [isThinkingExpanded, setIsThinkingExpanded] = useState(false);
  const [isLongExpanded, setIsLongExpanded] = useState(false);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [downvoteOpen, setDownvoteOpen] = useState(false);
  const [feedbackReason, setFeedbackReason] = useState(
    message.feedback?.reason ?? ''
  );

  const {
    customModels,
    liveFetchedModels,
    branchesByThread,
    openOrCreateArtifact,
    deleteMessage,
    togglePinMessage,
    setMessageFeedback,
    switchMessageBranch,
    addPinnedContext,
    addPromptPreset,
  } = useWorkspaceStore(
    useShallow((s) => ({
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      branchesByThread: s.branchesByThread,
      openOrCreateArtifact: s.openOrCreateArtifact,
      deleteMessage: s.deleteMessage,
      togglePinMessage: s.togglePinMessage,
      setMessageFeedback: s.setMessageFeedback,
      switchMessageBranch: s.switchMessageBranch,
      addPinnedContext: s.addPinnedContext,
      addPromptPreset: s.addPromptPreset,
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

  const anchorId = message.branchAnchorId ?? message.id;
  const branchRecord = branchesByThread?.[message.threadId]?.[anchorId];
  const hasMultipleBranches = Boolean(
    branchRecord && branchRecord.branches.length > 1
  );

  const parsedThinking = parseThinkingFromContent(message.content);
  const thinkingText = message.thinking ?? parsedThinking.thinking;
  const visibleContent =
    message.thinking || !parsedThinking.thinking
      ? message.content
      : parsedThinking.visibleContent;

  const lineCount = visibleContent ? visibleContent.split('\n').length : 0;
  const isLongMessage =
    !isStreaming && (visibleContent.length > 1800 || lineCount > 28);
  const shouldClamp = isLongMessage && !isLongExpanded;
  const hoverTimestamp = formatHoverTimestamp(message.createdAt);

  const handleCopy = async () => {
    if (!visibleContent) return;
    await navigator.clipboard.writeText(visibleContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleSaveAsPreset = () => {
    const raw = (visibleContent || message.content).trim();
    if (!raw) return;
    const title =
      raw
        .split('\n')[0]
        ?.replace(/^#+\s*/, '')
        .slice(0, 36) || 'Saved Prompt';
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 14) || 'saved';
    addPromptPreset({
      title,
      command: `/${slug}`,
      mode: 'chat',
      prompt: raw,
    });
    toast.success(`Saved preset "${title}" (/${slug})`);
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
    const utterance = new SpeechSynthesisUtterance(visibleContent);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const renderBranchSwitcher = () => {
    if (!hasMultipleBranches || !branchRecord) return null;
    const total = branchRecord.branches.length;
    const active = branchRecord.activeIndex;
    return (
      <div
        role="group"
        aria-label="Message version switcher"
        className="inline-flex items-center gap-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-secondary)]"
      >
        <button
          type="button"
          disabled={active === 0}
          onClick={() =>
            switchMessageBranch(message.threadId, anchorId, active - 1)
          }
          aria-label="Previous version"
          className="rounded p-0.5 hover:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="size-3" />
        </button>
        <span className="px-1">
          {active + 1}/{total}
        </span>
        <button
          type="button"
          disabled={active >= total - 1}
          onClick={() =>
            switchMessageBranch(message.threadId, anchorId, active + 1)
          }
          aria-label="Next version"
          className="rounded p-0.5 hover:bg-[var(--bg-surface)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight className="size-3" />
        </button>
      </div>
    );
  };

  if (isUser) {
    return (
      <div
        data-message-id={message.id}
        className="group flex flex-col items-end gap-1.5"
      >
        {message.attachments.length > 0 && (
          <div className="flex max-w-full flex-wrap justify-end gap-1.5">
            {message.attachments.map((att, idx) => (
              <Badge
                key={`${att.storagePath}-${idx}`}
                variant="secondary"
                title={att.name}
                className="max-w-full gap-1 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[11px]"
              >
                {att.type.startsWith('image/') ? (
                  <ImageIcon className="size-3 shrink-0 text-[var(--accent-primary)]" />
                ) : (
                  <FileText className="size-3 shrink-0 text-[var(--accent-primary)]" />
                )}
                <span className="truncate">
                  {middleTruncateFilename(att.name, 36)}
                </span>
                {att.useFullDocument && (
                  <span className="shrink-0 rounded bg-[var(--accent-primary)]/15 px-1 font-mono text-[9px] text-[var(--accent-primary)]">
                    Full doc
                  </span>
                )}
                {att.chunkCount ? (
                  <span className="shrink-0 font-mono text-[10px] tabular-nums opacity-80">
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
              aria-label="Edit prompt draft"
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
          <div className="flex max-w-[85%] flex-col items-end gap-1">
            <div
              className={cn(
                'rounded-2xl border bg-[var(--bg-subtle)] px-4 py-3 text-sm text-[var(--text-primary)]',
                message.isPinned
                  ? 'border-[var(--accent-primary)]/50'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="whitespace-pre-wrap leading-relaxed">
                {message.content}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {hoverTimestamp && (
                <time
                  dateTime={message.createdAt}
                  className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
                >
                  {hoverTimestamp}
                </time>
              )}

              {renderBranchSwitcher()}

              <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => void handleCopy()}
                        aria-label="Copy prompt"
                        title="Copy prompt"
                        className="size-6 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        {copied ? (
                          <Check className="size-3 text-[var(--status-live)]" />
                        ) : (
                          <Copy className="size-3" />
                        )}
                      </Button>
                    }
                  />
                  <TooltipContent side="bottom">Copy prompt</TooltipContent>
                </Tooltip>

                {(onEditAndResend || onEditAndResendById) && (
                  <Tooltip>
                    <TooltipTrigger
                      render={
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
                          className="size-6 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="size-3" />
                        </Button>
                      }
                    />
                    <TooltipContent side="bottom">
                      Edit &amp; Resend (creates branch)
                    </TooltipContent>
                  </Tooltip>
                )}

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={handleSaveAsPreset}
                        aria-label="Save message as preset"
                        title="Save message as preset"
                        className="size-6 text-[var(--text-muted)] hover:text-[var(--accent-primary)]"
                      >
                        <Sparkles className="size-3" />
                      </Button>
                    }
                  />
                  <TooltipContent side="bottom">Save as preset</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => togglePinMessage(message.threadId, message.id)}
                        aria-label={message.isPinned ? 'Unpin message' : 'Pin message'}
                        title={message.isPinned ? 'Unpin message' : 'Pin message'}
                        className={cn(
                          'size-6',
                          message.isPinned
                            ? 'text-[var(--accent-primary)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        )}
                      >
                        {message.isPinned ? (
                          <PinOff className="size-3" />
                        ) : (
                          <Pin className="size-3" />
                        )}
                      </Button>
                    }
                  />
                  <TooltipContent side="bottom">
                    {message.isPinned ? 'Unpin message' : 'Pin message'}
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        onClick={() => {
                          deleteMessage(message.threadId, message.id);
                          toast.success('Message deleted');
                        }}
                        aria-label="Delete message"
                        title="Delete message"
                        className="size-6 text-[var(--text-muted)] hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    }
                  />
                  <TooltipContent side="bottom">Delete message</TooltipContent>
                </Tooltip>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <article
      data-message-id={message.id}
      className={cn(
        'group w-full rounded-2xl border bg-[var(--bg-surface)] p-5 transition-colors',
        message.isPinned
          ? 'border-[var(--accent-primary)]/45 ring-1 ring-[var(--accent-primary)]/15'
          : 'border-[var(--border-hairline)]'
      )}
    >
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

          {(() => {
            const isFallback =
              message.routing?.status === 'fallback' || Boolean(message.fallbackInfo);
            if (!isFallback && !message.autoRouted && !message.routing) {
              return null;
            }
            const failedId =
              message.routing?.failedModel ??
              message.fallbackInfo?.failedModelId ??
              message.fallbackInfo?.requestedModelId;
            const failedDef = failedId
              ? getModelById(
                  resolveActiveModelId(failedId),
                  customModels,
                  liveFetchedModels
                )
              : undefined;
            const failedName = failedDef?.name ?? failedId ?? 'Primary model';
            const fallbackLabel = isFallback
              ? message.routing?.status === 'fallback' && message.routing.reason
                ? message.routing.reason
                : formatFallbackRoutingReason({
                    failedModelName: failedName,
                    failureCode: message.fallbackInfo?.failureCode,
                  })
              : null;

            const rawRoutedReason =
              message.routing?.status === 'routed'
                ? message.routing.reason
                : message.routingReason;
            const safeRoutedReason =
              rawRoutedReason &&
              modelDef &&
              modelDef.contextWindow < 900_000 &&
              /\b1M[-\s]?context\b/i.test(rawRoutedReason)
                ? rawRoutedReason.replace(/\b1M[-\s]?context\s*/gi, '').trim() ||
                  `${Math.round(modelDef.contextWindow / 1000)}K-context synthesis`
                : rawRoutedReason;

            const retryTargetId =
              isFallback && failedId && failedId !== 'auto'
                ? resolveActiveModelId(failedId)
                : message.modelId === 'gemini-4-hydrogen'
                  ? 'gemini-3.5-flash'
                  : 'gemini-4-hydrogen';
            const retryTargetDef = getModelById(
              retryTargetId,
              customModels,
              liveFetchedModels
            );
            const retryTargetName = retryTargetDef?.name ?? retryTargetId;

            return (
              <div className="flex flex-wrap items-center gap-1.5">
                {isFallback ? (
                  <span
                    title={
                      message.fallbackInfo?.capabilityWarning ??
                      message.fallbackInfo?.reason ??
                      fallbackLabel ??
                      undefined
                    }
                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-800 dark:text-amber-200"
                  >
                    <span>{fallbackLabel}</span>
                    {message.fallbackInfo?.restarted && (
                      <span className="opacity-80">· restarted</span>
                    )}
                  </span>
                ) : (
                  <span
                    title={
                      orchestratorDef
                        ? `Routed by Orchestration Layer (${orchestratorDef.name})`
                        : 'Routed by Orchestration Layer'
                    }
                    className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]"
                  >
                    <span>
                      Routed to {modelDef?.name ?? message.modelId ?? 'Smart'}
                    </span>
                    {safeRoutedReason && (
                      <span className="text-[var(--text-muted)]">
                        · {safeRoutedReason}
                      </span>
                    )}
                  </span>
                )}

                {(onRegenerateById || onRegenerate) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (onRegenerateById) {
                        onRegenerateById(message.id, retryTargetId);
                      } else if (onRegenerate) {
                        onRegenerate(retryTargetId);
                      }
                    }}
                    className="inline-flex items-center rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]/40 hover:bg-[var(--accent-primary)]/10"
                  >
                    Try with {retryTargetName}
                  </button>
                )}
              </div>
            );
          })()}

          {message.isPinned && (
            <Badge
              variant="secondary"
              className="gap-1 border border-[var(--accent-primary)]/35 bg-[var(--accent-primary)]/10 text-[11px] text-[var(--accent-primary)]"
            >
              <Pin className="size-2.5" />
              Pinned
            </Badge>
          )}

          {message.status === 'stopped' && !isStreaming && (
            <Badge
              variant="outline"
              className="border-[var(--border-strong)] bg-[var(--bg-subtle)] font-mono text-[11px] text-[var(--text-secondary)]"
            >
              Stopped
            </Badge>
          )}

          {isStreaming && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-primary)]">
              <span className="size-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
              STREAMING
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {renderBranchSwitcher()}

          {hoverTimestamp && (
            <time
              dateTime={message.createdAt}
              className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
            >
              {hoverTimestamp}
            </time>
          )}

          {totalTokens > 0 && message.tokenUsage && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    tabIndex={0}
                    className="cursor-default rounded px-1 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)] transition-colors group-hover:bg-[var(--bg-subtle)] group-hover:text-[var(--text-primary)]"
                  >
                    {totalTokens.toLocaleString()} tok ·{' '}
                    {message.modelId &&
                    calculateCostUsd(
                      message.modelId,
                      message.tokenUsage.promptTokens,
                      message.tokenUsage.completionTokens
                    ) === null &&
                    message.tokenUsage.estimatedCostUsd === 0
                      ? 'n/a'
                      : `$${message.tokenUsage.estimatedCostUsd.toFixed(4)}`}
                  </span>
                }
              />
              <TooltipContent side="bottom" className="font-mono text-[11px]">
                In {message.tokenUsage.promptTokens.toLocaleString()} · Out{' '}
                {message.tokenUsage.completionTokens.toLocaleString()}
                {(message.tokenUsage.cachedTokens ?? 0) > 0
                  ? ` · Cache ${message.tokenUsage.cachedTokens!.toLocaleString()}`
                  : ''}{' '}
                · Cost{' '}
                {message.modelId &&
                calculateCostUsd(
                  message.modelId,
                  message.tokenUsage.promptTokens,
                  message.tokenUsage.completionTokens
                ) === null &&
                message.tokenUsage.estimatedCostUsd === 0
                  ? 'n/a'
                  : `$${message.tokenUsage.estimatedCostUsd.toFixed(6)}`}
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      {/* Structured Tool-Call Cards (Web Search, Canvas, RAG) */}
      <ToolCallCards toolCalls={message.toolCalls} />

      {/* Collapsible Thinking / Reasoning Panel (Collapsed by default) */}
      {thinkingText && (
        <div className="mb-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70">
          <button
            type="button"
            onClick={() => setIsThinkingExpanded((prev) => !prev)}
            aria-expanded={isThinkingExpanded}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span className="flex items-center gap-2">
              <Brain className="size-3.5 text-[var(--accent-primary)]" />
              <span>
                {parsedThinking.isThinkingOpen
                  ? 'Reasoning in progress…'
                  : 'Thought Process'}
              </span>
              {message.thinkingDurationMs ? (
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  ({(message.thinkingDurationMs / 1000).toFixed(1)}s)
                </span>
              ) : null}
            </span>
            <ChevronDown
              className={cn(
                'size-3.5 transition-transform duration-150',
                !isThinkingExpanded && '-rotate-90'
              )}
            />
          </button>
          {isThinkingExpanded && (
            <div className="border-t border-[var(--border-hairline)] px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)]">
              {thinkingText}
            </div>
          )}
        </div>
      )}

      {/* Editorial Body (with Long-Message Collapsing & Plain-English Error Cards) */}
      {message.isError ? (() => {
        const msgErr = toUserFriendlyError(visibleContent || message.content);
        const canRetry = Boolean(
          (onRegenerate || onRegenerateById) && resolvedMsgModelId
        );
        return (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs text-destructive"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="size-3.5 shrink-0" />
              <span>{msgErr.title}</span>
            </div>
            <p className="text-[11px] leading-relaxed opacity-90">
              {msgErr.description}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {canRetry && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    if (!resolvedMsgModelId) return;
                    if (onRegenerateById) {
                      onRegenerateById(message.id, resolvedMsgModelId);
                    } else if (onRegenerate) {
                      onRegenerate(resolvedMsgModelId);
                    }
                  }}
                  className="h-6 gap-1 border-destructive/40 bg-[var(--bg-surface)] text-destructive hover:bg-destructive/10"
                >
                  <RefreshCw className="size-3" />
                  <span>Retry</span>
                </Button>
              )}
              {msgErr.rawDetails && (
                <button
                  type="button"
                  aria-expanded={showErrorDetails}
                  onClick={() => setShowErrorDetails((v) => !v)}
                  className="inline-flex h-6 items-center gap-1 rounded border border-destructive/30 bg-destructive/10 px-2 font-mono text-[10px] hover:bg-destructive/15"
                >
                  <span>Details</span>
                  <ChevronDown
                    className={cn(
                      'size-3 transition-transform',
                      !showErrorDetails && '-rotate-90'
                    )}
                  />
                </button>
              )}
            </div>
            {showErrorDetails && msgErr.rawDetails && (
              <pre className="w-full max-h-28 overflow-auto rounded-lg border border-destructive/25 bg-[var(--bg-canvas)]/90 p-2 font-mono text-[10px] whitespace-pre-wrap break-all text-[var(--text-secondary)]">
                {msgErr.rawDetails}
              </pre>
            )}
          </div>
        );
      })() : visibleContent ? (
        <div className="relative">
          <div
            className={cn(
              shouldClamp && 'max-h-[380px] overflow-hidden'
            )}
          >
            <LocalErrorBoundary
              label="Message formatting failed"
              rawText={visibleContent}
            >
              <MarkdownRenderer
                content={visibleContent}
                isStreaming={isStreaming}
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
            </LocalErrorBoundary>
            {isStreaming && (
              <span
                aria-hidden="true"
                className="ml-1 inline-block h-3.5 w-0.5 animate-pulse align-middle bg-[var(--accent-primary)]"
              />
            )}
          </div>

          {shouldClamp && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[var(--bg-surface)] to-transparent" />
          )}

          {isLongMessage && (
            <div className="mt-2 flex justify-center">
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => setIsLongExpanded((prev) => !prev)}
                className="h-7 border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {isLongExpanded
                  ? 'Collapse long message'
                  : `Show full message (${lineCount} lines)`}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div
          className={cn(
            'text-sm italic text-[var(--text-muted)]',
            isStreaming && 'animate-pulse'
          )}
        >
          {isStreaming
            ? parsedThinking.isThinkingOpen
              ? 'Reasoning…'
              : 'Generating response…'
            : ''}
        </div>
      )}

      <CitationPills citations={message.citations} />

      {/* Full Action Toolbar */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2.5">
        <div className="flex flex-wrap items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => void handleCopy()}
                  disabled={!visibleContent}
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
              }
            />
            <TooltipContent side="bottom">Copy response Markdown</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={handleToggleSpeech}
                  disabled={!visibleContent}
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
                      <span className="hidden sm:inline">Read Aloud</span>
                    </>
                  )}
                </Button>
              }
            />
            <TooltipContent side="bottom">
              {isSpeaking ? 'Stop speech playback' : 'Read response aloud'}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={!visibleContent}
                  onClick={() =>
                    openOrCreateArtifact({
                      threadId: message.threadId,
                      title:
                        visibleContent
                          .split('\n')[0]
                          ?.replace(/^#+\s*/, '')
                          .slice(0, 48) || 'Markdown Draft',
                      artifactType: 'markdown',
                      language: 'markdown',
                      content: visibleContent,
                      promptNote: 'Sent from chat message',
                    })
                  }
                  aria-label="Send message to Living Canvas"
                  title="Send to Canvas"
                  className="h-7 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <Layers className="size-3 text-[var(--accent-primary)]" />
                  <span className="hidden sm:inline">Canvas</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">Open in Living Canvas</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={!visibleContent}
                  onClick={() => {
                    addPinnedContext(message.threadId, {
                      title: `${modelDef?.name ?? 'Assistant'} note`,
                      content: visibleContent.slice(0, 1200),
                    });
                    toast.success('Added snippet to thread Pinned Context');
                  }}
                  aria-label="Pin snippet to thread context"
                  title="Pin to Context"
                  className="h-7 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <BookmarkPlus className="size-3 text-[var(--accent-primary)]" />
                  <span className="hidden md:inline">Pin Context</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">
              Save into persistent Pinned Context
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={!visibleContent}
                  onClick={handleSaveAsPreset}
                  aria-label="Save message as preset"
                  title="Save message as preset"
                  className="h-7 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <Sparkles className="size-3 text-[var(--accent-primary)]" />
                  <span className="hidden md:inline">Save Preset</span>
                </Button>
              }
            />
            <TooltipContent side="bottom">Save as reusable preset</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => togglePinMessage(message.threadId, message.id)}
                  aria-label={message.isPinned ? 'Unpin message' : 'Pin message'}
                  title={message.isPinned ? 'Unpin message' : 'Pin message'}
                  className={cn(
                    'size-7',
                    message.isPinned
                      ? 'text-[var(--accent-primary)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  {message.isPinned ? (
                    <PinOff className="size-3.5" />
                  ) : (
                    <Pin className="size-3.5" />
                  )}
                </Button>
              }
            />
            <TooltipContent side="bottom">
              {message.isPinned ? 'Unpin message' : 'Pin message'}
            </TooltipContent>
          </Tooltip>

          {/* Thumbs Up / Down Feedback */}
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Thumbs up"
                  aria-pressed={message.feedback?.rating === 'up'}
                  onClick={() => {
                    const next =
                      message.feedback?.rating === 'up'
                        ? null
                        : {
                            rating: 'up' as const,
                            updatedAt: new Date().toISOString(),
                          };
                    setMessageFeedback(message.threadId, message.id, next);
                    if (next) toast.success('Feedback recorded');
                  }}
                  className={cn(
                    'size-7',
                    message.feedback?.rating === 'up'
                      ? 'text-[var(--status-live)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <ThumbsUp className="size-3.5" />
                </Button>
              }
            />
            <TooltipContent side="bottom">Helpful response</TooltipContent>
          </Tooltip>

          <Popover open={downvoteOpen} onOpenChange={setDownvoteOpen}>
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Thumbs down"
                  title="Report issue / Thumbs down"
                  aria-pressed={message.feedback?.rating === 'down'}
                  className={cn(
                    'size-7',
                    message.feedback?.rating === 'down'
                      ? 'text-destructive'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  )}
                >
                  <ThumbsDown className="size-3.5" />
                </Button>
              }
            />
            <PopoverContent align="start" side="top" className="w-72 p-3">
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  What went wrong? (optional)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {FEEDBACK_REASONS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setFeedbackReason(chip)}
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[11px]',
                        feedbackReason === chip
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                      )}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <Textarea
                  value={feedbackReason}
                  onChange={(e) => setFeedbackReason(e.target.value)}
                  placeholder="Optional note..."
                  rows={2}
                  className="text-xs"
                />
                <div className="flex justify-end gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setDownvoteOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    onClick={() => {
                      setMessageFeedback(message.threadId, message.id, {
                        rating: 'down',
                        reason: feedbackReason.trim() || undefined,
                        updatedAt: new Date().toISOString(),
                      });
                      setDownvoteOpen(false);
                      toast.success('Feedback saved');
                    }}
                  >
                    Save Feedback
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => {
                    deleteMessage(message.threadId, message.id);
                    toast.success('Message deleted');
                  }}
                  aria-label="Delete message"
                  title="Delete message"
                  className="size-7 text-[var(--text-secondary)] hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              }
            />
            <TooltipContent side="bottom">Delete message</TooltipContent>
          </Tooltip>
        </div>

        {(onRegenerate || onRegenerateById) && (
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={isStreaming}
                    onClick={() => {
                      const targetId =
                        resolvedMsgModelId || DEFAULT_MODEL_ID;
                      onRegenerate?.(targetId);
                      onRegenerateById?.(message.id, targetId);
                    }}
                    aria-label="Regenerate response"
                    title="Regenerate response with same model"
                    className="h-7 gap-1 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <RefreshCw className="size-3" />
                    <span className="hidden sm:inline">Regenerate</span>
                  </Button>
                }
              />
              <TooltipContent side="bottom">
                Regenerate with {modelDef?.name ?? 'current model'}
              </TooltipContent>
            </Tooltip>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={isStreaming}
                    aria-label="Regenerate with model"
                    className="h-7 gap-1.5 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  />
                }
              >
                <span>Regenerate with…</span>
                <ChevronDown className="size-3 opacity-70" />
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-60">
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
          </div>
        )}
      </div>
    </article>
  );
}

export const MessageCard = memo(MessageCardImpl);
