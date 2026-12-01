'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Layers, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { LocalErrorBoundary } from '@/components/ui/error-boundary';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedMessage } from '@/types/ai';
import { SplitArenaView } from '../compare/SplitArenaView';
import { SynthesisCard } from '../compare/SynthesisCard';
import { ErrorFallbackBanner } from './ErrorFallbackBanner';
import { MessageCard } from './MessageCard';

const EMPTY_MESSAGES: UnifiedMessage[] = [];

type RenderBlock =
  | { kind: 'single'; message: UnifiedMessage; index: number }
  | {
      kind: 'arena';
      compareGroupId: string;
      columns: UnifiedMessage[];
      hasSynthesis: boolean;
    }
  | { kind: 'synthesis'; message: UnifiedMessage };

export function MessageStream({ threadId }: { threadId: string }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  const [handoffExpanded, setHandoffExpanded] = useState(false);
  const {
    messagesByThread,
    handoffByThread,
    streamingThreadId,
    synthesizingGroupId,
    lastFallbackNotice,
    lastErrorMessage,
    retryLastChatMessage,
    editAndResendMessage,
    regenerateMessage,
    synthesizeCompareGroup,
    dismissFallbackNotice,
    dismissError,
  } = useWorkspaceStore();

  const messages = messagesByThread[threadId] ?? EMPTY_MESSAGES;
  const handoffLedger = handoffByThread[threadId];
  const isThreadStreaming = streamingThreadId === threadId;
  const lastMessageContent = messages[messages.length - 1]?.content;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, lastMessageContent]);

  const blocks = useMemo<RenderBlock[]>(() => {
    const result: RenderBlock[] = [];
    let i = 0;

    while (i < messages.length) {
      const current = messages[i];
      if (current.isSynthesized) {
        result.push({ kind: 'synthesis', message: current });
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
        });
        continue;
      }

      result.push({ kind: 'single', message: current, index: i });
      i += 1;
    }

    return result;
  }, [messages]);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 pb-6">
      <ErrorFallbackBanner
        fallbackInfo={lastFallbackNotice}
        errorMessage={lastErrorMessage}
        onRetry={() => void retryLastChatMessage()}
        onDismissFallback={dismissFallbackNotice}
        onDismissError={dismissError}
      />

      {handoffLedger && (
        <div className="mx-auto w-full max-w-3xl rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setHandoffExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-1.5 font-semibold text-primary">
              {handoffExpanded ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              <Layers className="size-3.5" />
              Context Handoff Ledger Active
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              from {handoffLedger.lastModelId}
            </Badge>
          </button>
          <p className="mt-1 text-muted-foreground">
            <strong className="text-foreground">Goal:</strong>{' '}
            {handoffLedger.goal}
          </p>
          {handoffExpanded && (
            <div className="mt-2.5 space-y-1.5 border-t border-primary/15 pt-2 text-[11px] text-muted-foreground">
              {handoffLedger.currentState && (
                <p>
                  <strong className="text-foreground">State:</strong>{' '}
                  {handoffLedger.currentState}
                </p>
              )}
              {handoffLedger.decisions.length > 0 && (
                <p>
                  <strong className="text-foreground">Decisions:</strong>{' '}
                  {handoffLedger.decisions.join(' · ')}
                </p>
              )}
              {handoffLedger.constraints.length > 0 && (
                <p>
                  <strong className="text-foreground">Constraints:</strong>{' '}
                  {handoffLedger.constraints.join(' · ')}
                </p>
              )}
              {handoffLedger.openQuestions.length > 0 && (
                <p>
                  <strong className="text-foreground">Open Questions:</strong>{' '}
                  {handoffLedger.openQuestions.join(' · ')}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {messages.length === 0 ? (
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 p-8 text-center">
          <Sparkles className="mb-2 size-5 text-primary" />
          <h2 className="text-sm font-semibold">Thread Ready</h2>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Send a prompt below to stream chat, attach multimodal files, ground
            with Tavily Web Search, or run Split Compare.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {blocks.map((block, idx) => {
            if (block.kind === 'arena') {
              return (
                <SplitArenaView
                  key={`arena-${block.compareGroupId}-${idx}`}
                  columns={block.columns}
                  isStreaming={isThreadStreaming && idx === blocks.length - 1}
                  isSynthesizing={synthesizingGroupId === block.compareGroupId}
                  hasSynthesis={block.hasSynthesis}
                  onSynthesize={() =>
                    void synthesizeCompareGroup(threadId, block.compareGroupId)
                  }
                />
              );
            }

            if (block.kind === 'synthesis') {
              return (
                <div key={block.message.id} className="mx-auto w-full max-w-3xl">
                  <SynthesisCard message={block.message} />
                </div>
              );
            }

            const isLastAssistant =
              isThreadStreaming &&
              block.index === messages.length - 1 &&
              block.message.role === 'assistant';

            return (
              <div key={block.message.id} className="mx-auto w-full max-w-3xl">
                <LocalErrorBoundary title="Message Render Fallback">
                  <MessageCard
                    message={block.message}
                    isStreaming={isLastAssistant}
                    onEditAndResend={
                      block.message.role === 'user'
                        ? (newContent) =>
                            void editAndResendMessage(
                              threadId,
                              block.message.id,
                              newContent
                            )
                        : undefined
                    }
                    onRegenerate={
                      block.message.role === 'assistant'
                        ? (targetModelId) =>
                            void regenerateMessage(
                              threadId,
                              block.message.id,
                              targetModelId
                            )
                        : undefined
                    }
                  />
                </LocalErrorBoundary>
              </div>
            );
          })}
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}
