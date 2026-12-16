'use client';

import {
  memo,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Layers,
  MessageSquarePlus,
  Quote,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import { LoomaMark } from '@/components/shell/LoomaMark';
import {
  getStreamingBufferText,
  subscribeStreamingBuffer,
} from '@/lib/ai/streaming-bus';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';
import { SplitArenaView } from '../compare/SplitArenaView';
import { SynthesisCard } from '../compare/SynthesisCard';
import { ErrorFallbackBanner } from './ErrorFallbackBanner';
import { MessageCard } from './MessageCard';

const EMPTY_MESSAGES: UnifiedMessage[] = [];

type RenderBlock =
  | {
      kind: 'single';
      message: UnifiedMessage;
      index: number;
      dateKey: string;
      dateLabel: string;
    }
  | {
      kind: 'arena';
      compareGroupId: string;
      columns: UnifiedMessage[];
      hasSynthesis: boolean;
      dateKey: string;
      dateLabel: string;
    }
  | {
      kind: 'synthesis';
      message: UnifiedMessage;
      dateKey: string;
      dateLabel: string;
    };

function formatDateDivider(isoDate: string): { key: string; label: string } {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return { key: 'today', label: 'Today' };
  }
  const now = new Date();
  const todayStr = now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  const dateKey = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  if (date.toDateString() === todayStr) {
    return { key: dateKey, label: 'Today' };
  }
  if (date.toDateString() === yesterday.toDateString()) {
    return { key: dateKey, label: 'Yesterday' };
  }
  return {
    key: dateKey,
    label: date.toLocaleDateString([], {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
  };
}

/**
 * Isolated streaming wrapper so incoming ~30fps coalesced token updates only
 * re-render the actively streaming assistant bubble while all prior messages
 * remain untouched.
 */
const StreamingBubble = memo(function StreamingBubble({
  message,
  onRegenerateById,
}: {
  message: UnifiedMessage;
  onRegenerateById: (messageId: string, targetModelId: string) => void;
}) {
  const bufferedRef = useRef<string>(
    getStreamingBufferText(message.id) ?? message.content
  );
  const rafRef = useRef<number | null>(null);
  const [streamState, setStreamState] = useState<{
    messageId: string;
    text: string;
  }>(() => ({
    messageId: message.id,
    text: getStreamingBufferText(message.id) ?? message.content,
  }));

  useEffect(() => {
    bufferedRef.current = getStreamingBufferText(message.id) ?? message.content;

    const unsubscribe = subscribeStreamingBuffer(message.id, (nextText) => {
      bufferedRef.current = nextText;
      if (rafRef.current !== null) return;
      if (typeof requestAnimationFrame === 'function') {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = null;
          setStreamState({ messageId: message.id, text: bufferedRef.current });
        });
      } else {
        setStreamState({ messageId: message.id, text: bufferedRef.current });
      }
    });

    return () => {
      unsubscribe();
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [message.id, message.content]);

  const activeText =
    streamState.messageId === message.id
      ? streamState.text
      : (getStreamingBufferText(message.id) ?? message.content);

  const effectiveMessage = useMemo(
    () =>
      activeText !== message.content
        ? { ...message, content: activeText }
        : message,
    [message, activeText]
  );

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="mx-auto w-full max-w-3xl"
    >
      <LocalErrorBoundary title="Message Render Fallback">
        <MessageCard
          message={effectiveMessage}
          isStreaming
          onRegenerateById={onRegenerateById}
        />
      </LocalErrorBoundary>
    </div>
  );
});

const UNPIN_THRESHOLD_PX = 120;

export function MessageStream({
  threadId,
  scrollContainerRef,
  jumpOverlayContainer,
}: {
  threadId: string;
  scrollContainerRef?: RefObject<HTMLDivElement | null>;
  jumpOverlayContainer?: HTMLDivElement | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contentListRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const [handoffExpanded, setHandoffExpanded] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [pinnedToBottom, setPinnedToBottom] = useState(true);
  const [selectionMenu, setSelectionMenu] = useState<{
    text: string;
    x: number;
    y: number;
    copied?: boolean;
  } | null>(null);

  const messages = useWorkspaceStore(
    (s) => s.messagesByThread[threadId] ?? EMPTY_MESSAGES
  );
  const handoffLedger = useWorkspaceStore((s) => s.handoffByThread[threadId]);
  const isThreadStreaming = useWorkspaceStore(
    (s) => s.streamingThreadId === threadId
  );

  const {
    mode,
    compareModels,
    savedCompareLineups,
    applyCompareLineup,
    synthesizingGroupId,
    lastFallbackNotice,
    lastErrorMessage,
    lastErrorRawDetails,
    retryLastChatMessage,
    editAndResendMessage,
    regenerateMessage,
    synthesizeCompareGroup,
    dismissFallbackNotice,
    dismissError,
    drafts,
    setDraft,
  } = useWorkspaceStore(
    useShallow((s) => ({
      mode: s.mode,
      compareModels: s.compareModels,
      savedCompareLineups: s.savedCompareLineups,
      applyCompareLineup: s.applyCompareLineup,
      synthesizingGroupId: s.synthesizingGroupId,
      lastFallbackNotice: s.lastFallbackNotice,
      lastErrorMessage: s.lastErrorMessage,
      lastErrorRawDetails: s.lastErrorRawDetails,
      retryLastChatMessage: s.retryLastChatMessage,
      editAndResendMessage: s.editAndResendMessage,
      regenerateMessage: s.regenerateMessage,
      synthesizeCompareGroup: s.synthesizeCompareGroup,
      dismissFallbackNotice: s.dismissFallbackNotice,
      dismissError: s.dismissError,
      drafts: s.drafts,
      setDraft: s.setDraft,
    }))
  );

  const lastMessage = messages[messages.length - 1];
  const lastMessageContent = lastMessage?.content;
  const lastMessageRole = lastMessage?.role;
  const hasMessages = messages.length > 0;

  const scrollParentRef = useRef<HTMLElement | null>(null);
  const pinnedToBottomRef = useRef(true);
  const lastScrollTopRef = useRef(0);
  const isSmoothScrollingRef = useRef(false);
  const smoothScrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const userScrollPauseUntilRef = useRef(0);
  const prevStreamingRef = useRef(false);
  const prevMessageCountRef = useRef(messages.length);
  const prevThreadIdRef = useRef(threadId);

  const resolveScrollParent = useCallback((): HTMLElement | null => {
    if (scrollContainerRef?.current) {
      return scrollContainerRef.current;
    }
    let node = containerRef.current?.parentElement ?? null;
    while (node) {
      const style = window.getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY)) return node;
      node = node.parentElement;
    }
    return null;
  }, [scrollContainerRef]);

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      const parent = scrollParentRef.current ?? resolveScrollParent();
      if (parent) {
        scrollParentRef.current = parent;
        if (smoothScrollTimeoutRef.current !== null) {
          clearTimeout(smoothScrollTimeoutRef.current);
          smoothScrollTimeoutRef.current = null;
        }
        if (behavior === 'smooth' && typeof parent.scrollTo === 'function') {
          isSmoothScrollingRef.current = true;
          parent.scrollTo({ top: parent.scrollHeight, behavior: 'smooth' });
          smoothScrollTimeoutRef.current = setTimeout(() => {
            isSmoothScrollingRef.current = false;
            smoothScrollTimeoutRef.current = null;
            if (pinnedToBottomRef.current) {
              parent.scrollTop = parent.scrollHeight;
              lastScrollTopRef.current = parent.scrollTop;
            }
          }, 700);
        } else {
          isSmoothScrollingRef.current = false;
          parent.scrollTop = parent.scrollHeight;
          lastScrollTopRef.current = parent.scrollTop;
        }
        return;
      }
      if (typeof endRef.current?.scrollIntoView === 'function') {
        endRef.current.scrollIntoView({ behavior, block: 'end' });
      }
    },
    [resolveScrollParent]
  );

  // Reset scroll state cleanly when switching threads
  useEffect(() => {
    if (prevThreadIdRef.current !== threadId) {
      prevThreadIdRef.current = threadId;
      prevStreamingRef.current = false;
      prevMessageCountRef.current = messages.length;
      pinnedToBottomRef.current = true;
      isSmoothScrollingRef.current = false;
      userScrollPauseUntilRef.current = 0;
      lastScrollTopRef.current = 0;
      setPinnedToBottom(true);
      setShowJumpToLatest(false);
      scrollToBottom('auto');
    }
  }, [threadId, messages.length, scrollToBottom]);

  // Attach scroll listener + ResizeObserver cleanly (never tears down on every message/token update)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasMessages) {
      setShowJumpToLatest(false);
      return;
    }

    const scrollParent = resolveScrollParent();
    scrollParentRef.current = scrollParent;

    if (scrollParent && pinnedToBottomRef.current) {
      scrollParent.scrollTop = scrollParent.scrollHeight;
      lastScrollTopRef.current = scrollParent.scrollTop;
    } else if (scrollParent) {
      lastScrollTopRef.current = scrollParent.scrollTop;
    }

    const handleScroll = () => {
      if (scrollParent) {
        const currentTop = scrollParent.scrollTop;
        const distanceFromBottom =
          scrollParent.scrollHeight - currentTop - scrollParent.clientHeight;
        const scrolledUp = currentTop < lastScrollTopRef.current - 2;
        lastScrollTopRef.current = currentTop;

        if (isSmoothScrollingRef.current) {
          if (distanceFromBottom <= 24) {
            isSmoothScrollingRef.current = false;
            if (smoothScrollTimeoutRef.current !== null) {
              clearTimeout(smoothScrollTimeoutRef.current);
              smoothScrollTimeoutRef.current = null;
            }
            pinnedToBottomRef.current = true;
            setPinnedToBottom(true);
            setShowJumpToLatest(false);
            return;
          }
          if (!scrolledUp) {
            // Downward smooth scroll animation in flight — keep Jump-to-Latest hidden
            return;
          }
          // User interrupted smooth scroll by scrolling upward
          isSmoothScrollingRef.current = false;
          if (smoothScrollTimeoutRef.current !== null) {
            clearTimeout(smoothScrollTimeoutRef.current);
            smoothScrollTimeoutRef.current = null;
          }
        }

        if (distanceFromBottom <= UNPIN_THRESHOLD_PX) {
          if (scrolledUp && distanceFromBottom > 4) {
            userScrollPauseUntilRef.current = performance.now() + 250;
          }
          if (!pinnedToBottomRef.current) {
            pinnedToBottomRef.current = true;
            setPinnedToBottom(true);
          }
          setShowJumpToLatest(false);
          return;
        }

        // Only unpin when the user actually scrolled up (or was already unpinned).
        // Never unpin merely because streaming content expanded scrollHeight.
        if (scrolledUp || !pinnedToBottomRef.current) {
          pinnedToBottomRef.current = false;
          setPinnedToBottom(false);
          setShowJumpToLatest(true);
        }
        return;
      }

      if (endRef.current) {
        const rect = endRef.current.getBoundingClientRect();
        const away = rect.bottom - window.innerHeight > UNPIN_THRESHOLD_PX;
        setShowJumpToLatest(away);
        pinnedToBottomRef.current = !away;
        setPinnedToBottom(!away);
      }
    };

    let lastTouchY: number | null = null;
    const handleTouchStart = (e: TouchEvent) => {
      lastTouchY = e.touches[0]?.clientY ?? null;
    };
    const handleTouchMove = (e: TouchEvent) => {
      const currentY = e.touches[0]?.clientY ?? null;
      if (lastTouchY !== null && currentY !== null && currentY > lastTouchY + 4) {
        // Finger dragging downward scrolls the message pane upward
        userScrollPauseUntilRef.current = performance.now() + 250;
        if (isSmoothScrollingRef.current) {
          isSmoothScrollingRef.current = false;
        }
      }
      lastTouchY = currentY;
    };

    const handleWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) {
        userScrollPauseUntilRef.current = performance.now() + 250;
        if (isSmoothScrollingRef.current) {
          isSmoothScrollingRef.current = false;
        }
      }
    };

    const handleScrollEnd = () => {
      if (isSmoothScrollingRef.current) {
        isSmoothScrollingRef.current = false;
        if (smoothScrollTimeoutRef.current !== null) {
          clearTimeout(smoothScrollTimeoutRef.current);
          smoothScrollTimeoutRef.current = null;
        }
        if (scrollParent && pinnedToBottomRef.current) {
          scrollParent.scrollTop = scrollParent.scrollHeight;
          lastScrollTopRef.current = scrollParent.scrollTop;
        }
      }
    };

    const handleWindowResize = () => {
      if (pinnedToBottomRef.current && !isSmoothScrollingRef.current) {
        scrollToBottom('auto');
      } else {
        handleScroll();
      }
    };

    const target: EventTarget = scrollParent ?? window;
    target.addEventListener('scroll', handleScroll, { passive: true });
    target.addEventListener('scrollend', handleScrollEnd, { passive: true });
    if (scrollParent) {
      scrollParent.addEventListener('wheel', handleWheel, { passive: true });
      scrollParent.addEventListener('touchstart', handleTouchStart, {
        passive: true,
      });
      scrollParent.addEventListener('touchmove', handleTouchMove, {
        passive: true,
      });
    }
    window.addEventListener('resize', handleWindowResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (
          pinnedToBottomRef.current &&
          !isSmoothScrollingRef.current &&
          performance.now() >= userScrollPauseUntilRef.current
        ) {
          scrollToBottom('auto');
        }
      });
      resizeObserver.observe(container);
      if (contentListRef.current) {
        resizeObserver.observe(contentListRef.current);
      }
    }

    return () => {
      target.removeEventListener('scroll', handleScroll);
      target.removeEventListener('scrollend', handleScrollEnd);
      if (scrollParent) {
        scrollParent.removeEventListener('wheel', handleWheel);
        scrollParent.removeEventListener('touchstart', handleTouchStart);
        scrollParent.removeEventListener('touchmove', handleTouchMove);
      }
      window.removeEventListener('resize', handleWindowResize);
      resizeObserver?.disconnect();
      if (smoothScrollTimeoutRef.current !== null) {
        clearTimeout(smoothScrollTimeoutRef.current);
        smoothScrollTimeoutRef.current = null;
      }
    };
  }, [threadId, hasMessages, resolveScrollParent, scrollToBottom]);

  // Immediately re-pin & scroll to bottom when a new stream starts or a new user message is sent,
  // and keep locked to bottom on message updates when pinned.
  useEffect(() => {
    const startedStreaming = isThreadStreaming && !prevStreamingRef.current;
    const appendedUserMessage =
      messages.length > prevMessageCountRef.current &&
      lastMessageRole === 'user';

    prevStreamingRef.current = isThreadStreaming;
    prevMessageCountRef.current = messages.length;

    if (startedStreaming || appendedUserMessage) {
      userScrollPauseUntilRef.current = 0;
      isSmoothScrollingRef.current = false;
      pinnedToBottomRef.current = true;
      setPinnedToBottom(true);
      setShowJumpToLatest(false);
      scrollToBottom('auto');
      return;
    }

    if (
      pinnedToBottomRef.current &&
      pinnedToBottom &&
      !isSmoothScrollingRef.current
    ) {
      scrollToBottom('auto');
    }
  }, [
    isThreadStreaming,
    messages.length,
    lastMessageContent,
    lastMessageRole,
    pinnedToBottom,
    scrollToBottom,
  ]);

  // Selection popover detection within message stream
  const handleSelectionCheck = useCallback(() => {
    if (typeof window === 'undefined') return;
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (text.length < 3 || !sel || sel.rangeCount === 0) {
      setSelectionMenu(null);
      return;
    }
    const range = sel.getRangeAt(0);
    if (!containerRef.current?.contains(range.commonAncestorContainer)) {
      setSelectionMenu(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    const clampedX = Math.max(
      140,
      Math.min(window.innerWidth - 160, rect.left + rect.width / 2)
    );
    const clampedY = Math.max(70, rect.top - 10);
    setSelectionMenu({ text, x: clampedX, y: clampedY });
  }, []);

  useEffect(() => {
    const clearSelection = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-selection-popover]')) return;
      const selText = window.getSelection()?.toString().trim() ?? '';
      if (selText.length < 3) setSelectionMenu(null);
    };
    document.addEventListener('mousedown', clearSelection);
    return () => document.removeEventListener('mousedown', clearSelection);
  }, []);

  const handleEditAndResendById = useCallback(
    (messageId: string, newContent: string) => {
      void editAndResendMessage(threadId, messageId, newContent);
    },
    [editAndResendMessage, threadId]
  );

  const handleRegenerateById = useCallback(
    (messageId: string, targetModelId: string) => {
      void regenerateMessage(threadId, messageId, targetModelId);
    },
    [regenerateMessage, threadId]
  );

  const blocks = useMemo<RenderBlock[]>(() => {
    const result: RenderBlock[] = [];
    let i = 0;

    while (i < messages.length) {
      const current = messages[i];
      const div = formatDateDivider(current.createdAt);
      if (current.isSynthesized) {
        result.push({
          kind: 'synthesis',
          message: current,
          dateKey: div.key,
          dateLabel: div.label,
        });
        i += 1;
        continue;
      }

      if (current.role === 'assistant' && current.compareGroupId) {
        const groupId = current.compareGroupId;
        const columns: UnifiedMessage[] = [];
        while (
          i < messages.length &&
          messages[i].role === 'assistant' &&
          messages[i].compareGroupId === groupId &&
          !messages[i].isSynthesized
        ) {
          columns.push(messages[i]);
          i += 1;
        }
        const hasSynthesis = messages.some(
          (m) => m.compareGroupId === groupId && m.isSynthesized
        );
        result.push({
          kind: 'arena',
          compareGroupId: groupId,
          columns,
          hasSynthesis,
          dateKey: div.key,
          dateLabel: div.label,
        });
        continue;
      }

      result.push({
        kind: 'single',
        message: current,
        index: i,
        dateKey: div.key,
        dateLabel: div.label,
      });
      i += 1;
    }

    return result;
  }, [messages]);

  const jumpToLatest = () => {
    userScrollPauseUntilRef.current = 0;
    pinnedToBottomRef.current = true;
    setPinnedToBottom(true);
    setShowJumpToLatest(false);
    scrollToBottom('smooth');
  };

  const applySelectionToDraft = (prefix: string) => {
    if (!selectionMenu) return;
    const existingDraft = drafts?.[threadId] ?? '';
    const insertion = `${prefix}${selectionMenu.text}\n\n`;
    setDraft(
      threadId,
      existingDraft.trim() ? `${existingDraft.trimEnd()}\n\n${insertion}` : insertion
    );
    setSelectionMenu(null);
    window.getSelection()?.removeAllRanges();
    const textarea = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Prompt composer"]'
    );
    textarea?.focus();
  };

  return (
    <div
      ref={containerRef}
      onMouseUp={handleSelectionCheck}
      onKeyUp={handleSelectionCheck}
      className="relative mx-auto flex w-full min-w-0 max-w-4xl flex-1 flex-col gap-4 pb-6"
    >
      {/* Text-Selection Contextual Popover */}
      {selectionMenu && (
        <div
          data-selection-popover="true"
          style={{
            left: `${selectionMenu.x}px`,
            top: `${selectionMenu.y}px`,
            transform: 'translate(-50%, -100%)',
          }}
          className="fixed z-40 flex items-center gap-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 py-1 opacity-100 shadow-[var(--shadow-popover,0_12px_32px_rgba(20,20,19,0.2))]"
        >
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => applySelectionToDraft('Ask about:\n> ')}
            className="h-6 gap-1 rounded-full px-2 text-[11px] font-medium"
          >
            <MessageSquarePlus className="size-3 text-[var(--accent-primary)]" />
            Ask about this
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => applySelectionToDraft('> ')}
            className="h-6 gap-1 rounded-full px-2 text-[11px] font-medium"
          >
            <Quote className="size-3 text-[var(--accent-primary)]" />
            Quote
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={async () => {
              await navigator.clipboard.writeText(
                `> ${selectionMenu.text.replace(/\n/g, '\n> ')}`
              );
              toast.success('Copied selection as Markdown quote');
              setSelectionMenu(null);
            }}
            className="h-6 gap-1 rounded-full px-2 text-[11px] font-medium"
          >
            {selectionMenu.copied ? (
              <Check className="size-3 text-[var(--status-live)]" />
            ) : (
              <Copy className="size-3" />
            )}
            Copy Markdown
          </Button>
        </div>
      )}

      <ErrorFallbackBanner
        fallbackInfo={lastFallbackNotice}
        errorMessage={lastErrorMessage}
        rawErrorDetails={lastErrorRawDetails}
        onRetry={() => void retryLastChatMessage()}
        onDismissFallback={dismissFallbackNotice}
        onDismissError={dismissError}
      />

      {handoffLedger && (
        <div className="mx-auto w-full max-w-3xl rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setHandoffExpanded((prev) => !prev)}
            aria-expanded={handoffExpanded}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-1.5 font-semibold text-[var(--accent-primary)]">
              {handoffExpanded ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              <Layers className="size-3.5" />
              Context Handoff Ledger Active
            </span>
            <Badge
              variant="outline"
              className="font-mono text-[10px] tabular-nums"
            >
              from {handoffLedger.lastModelId}
            </Badge>
          </button>
          <p className="mt-1 text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">Goal:</strong>{' '}
            {handoffLedger.goal}
          </p>
          {handoffExpanded && (
            <div className="mt-2.5 space-y-1.5 border-t border-[var(--accent-primary)]/20 pt-2 text-[11px] text-[var(--text-secondary)]">
              {handoffLedger.currentState && (
                <p>
                  <strong className="text-[var(--text-primary)]">State:</strong>{' '}
                  {handoffLedger.currentState}
                </p>
              )}
              {handoffLedger.decisions.length > 0 && (
                <p>
                  <strong className="text-[var(--text-primary)]">
                    Decisions:
                  </strong>{' '}
                  {handoffLedger.decisions.join(' · ')}
                </p>
              )}
              {handoffLedger.constraints.length > 0 && (
                <p>
                  <strong className="text-[var(--text-primary)]">
                    Constraints:
                  </strong>{' '}
                  {handoffLedger.constraints.join(' · ')}
                </p>
              )}
              {handoffLedger.openQuestions.length > 0 && (
                <p>
                  <strong className="text-[var(--text-primary)]">
                    Open Questions:
                  </strong>{' '}
                  {handoffLedger.openQuestions.join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {messages.length === 0 ? (
        mode === 'compare' ? (
          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
            <LoomaMark className="mb-2.5 size-5 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Split Arena Ready · {compareModels.length} Models Selected
            </h2>
            <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">
              Compare up to 4 models side-by-side with Blind Mode, Diff View, Judge
              Model scoring, and Synthesis.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {(savedCompareLineups ?? []).slice(0, 3).map((lineup) => (
                <Button
                  key={lineup.id}
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => applyCompareLineup(lineup.id)}
                  className="h-7 rounded-full border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 text-[11px]"
                >
                  {lineup.name} ({lineup.models.length})
                </Button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {[
                'Compare PostgreSQL vs DynamoDB for multi-region writes',
                'Write a TypeScript exponential backoff helper with AbortSignal',
              ].map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => setDraft(threadId, starter)}
                  className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center">
            <LoomaMark className="mb-2.5 size-5 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Session Ready
            </h2>
            <p className="mt-1 max-w-sm text-xs text-[var(--text-secondary)]">
              Send a prompt below to stream chat, attach multimodal files, ground
              with Tavily Web Search, or run Split Compare.
            </p>
          </div>
        )
      ) : (
        <div ref={contentListRef} className="space-y-4">
          {blocks.map((block, idx) => {
            const showDateHeader =
              idx === 0 || blocks[idx - 1].dateKey !== block.dateKey;

            const dateDivider = showDateHeader ? (
              <div className="sticky top-2 z-20 mx-auto my-1 w-fit rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-0.5 font-mono text-[11px] font-medium text-[var(--text-secondary)] shadow-xs">
                {block.dateLabel}
              </div>
            ) : null;

            if (block.kind === 'arena') {
              return (
                <div
                  key={`arena-${block.compareGroupId}-${idx}`}
                  className="space-y-3"
                >
                  {dateDivider}
                  <SplitArenaView
                    columns={block.columns}
                    isStreaming={isThreadStreaming && idx === blocks.length - 1}
                    isSynthesizing={synthesizingGroupId === block.compareGroupId}
                    hasSynthesis={block.hasSynthesis}
                    onSynthesize={() =>
                      void synthesizeCompareGroup(threadId, block.compareGroupId)
                    }
                  />
                </div>
              );
            }

            if (block.kind === 'synthesis') {
              return (
                <div
                  key={block.message.id}
                  className="studio-message-item mx-auto w-full max-w-3xl space-y-3"
                >
                  {dateDivider}
                  <SynthesisCard message={block.message} />
                </div>
              );
            }

            const isLastAssistant =
              isThreadStreaming &&
              block.index === messages.length - 1 &&
              block.message.role === 'assistant';

            if (isLastAssistant) {
              return (
                <div key={block.message.id} className="space-y-3">
                  {dateDivider}
                  <StreamingBubble
                    message={block.message}
                    onRegenerateById={handleRegenerateById}
                  />
                </div>
              );
            }

            return (
              <div
                key={block.message.id}
                className="studio-message-item mx-auto w-full max-w-3xl space-y-3"
              >
                {dateDivider}
                <LocalErrorBoundary title="Message Render Fallback">
                  <MessageCard
                    message={block.message}
                    onEditAndResendById={
                      block.message.role === 'user'
                        ? handleEditAndResendById
                        : undefined
                    }
                    onRegenerateById={
                      block.message.role === 'assistant'
                        ? handleRegenerateById
                        : undefined
                    }
                  />
                </LocalErrorBoundary>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Jump-to-Latest Pill — portaled above pinned composer when overlay slot is provided */}
      {showJumpToLatest &&
        (jumpOverlayContainer ? (
          createPortal(
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={jumpToLatest}
              aria-label="Jump to latest message"
              className="pointer-events-auto h-8 gap-1.5 rounded-full border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3.5 text-xs font-medium text-[var(--text-primary)] shadow-lg backdrop-blur-md hover:bg-[var(--bg-subtle)]"
            >
              <ArrowDown className="size-3.5 text-[var(--accent-primary)]" />
              <span>Jump to latest</span>
            </Button>,
            jumpOverlayContainer
          )
        ) : (
          <div className="pointer-events-none sticky bottom-3 z-20 mx-auto flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={jumpToLatest}
              aria-label="Jump to latest message"
              className="pointer-events-auto h-8 gap-1.5 rounded-full border-[var(--border-strong)] bg-[var(--bg-surface)]/95 px-3.5 text-xs font-medium text-[var(--text-primary)] shadow-lg backdrop-blur-md hover:bg-[var(--bg-subtle)]"
            >
              <ArrowDown className="size-3.5 text-[var(--accent-primary)]" />
              <span>Jump to latest</span>
            </Button>
          </div>
        ))}

      <div ref={endRef} />
    </div>
  );
}
