'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import {
  Check,
  ChevronDown,
  Columns2,
  Download,
  FileText,
  Link2,
  MessageSquare,
  Printer,
  Share2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import {
  DEFAULT_MODEL_ID,
  getModelById,
  getModelsByMode,
  resolveActiveModelId,
} from '@/lib/ai/registry';
import {
  encodeThreadSharePayload,
  triggerThreadJsonExport,
  triggerThreadMarkdownExport,
  triggerThreadPdfPrint,
} from '@/lib/ai/share';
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
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { MessageStream } from '@/components/chat/MessageStream';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';

export function ThreadStage({ threadId }: { threadId: string }) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [jumpOverlayEl, setJumpOverlayEl] = useState<HTMLDivElement | null>(
    null
  );
  const {
    activeModel,
    customModels,
    liveFetchedModels,
    threads,
    messagesByThread,
    mode,
    pinnedContextByThread,
    setMode,
    setActiveThreadId,
    setActiveModel,
    switchModelWithHandoff,
    hydrateThreadMessages,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      customModels: s.customModels,
      liveFetchedModels: s.liveFetchedModels,
      threads: s.threads,
      messagesByThread: s.messagesByThread,
      mode: s.mode,
      pinnedContextByThread: s.pinnedContextByThread,
      setMode: s.setMode,
      setActiveThreadId: s.setActiveThreadId,
      setActiveModel: s.setActiveModel,
      switchModelWithHandoff: s.switchModelWithHandoff,
      hydrateThreadMessages: s.hydrateThreadMessages,
    }))
  );

  const currentThread = threads.find((t) => t.id === threadId);
  const threadMessages = messagesByThread[threadId] ?? [];

  useEffect(() => {
    setActiveThreadId(threadId);
    if (currentThread?.activeModel) {
      setActiveModel(resolveActiveModelId(currentThread.activeModel));
    }
    void hydrateThreadMessages(threadId);
  }, [
    currentThread?.activeModel,
    hydrateThreadMessages,
    setActiveModel,
    setActiveThreadId,
    threadId,
  ]);

  const effectiveModelId = resolveActiveModelId(
    currentThread?.activeModel ?? activeModel ?? DEFAULT_MODEL_ID
  );
  const activeModelDef =
    getModelById(effectiveModelId, customModels, liveFetchedModels) ??
    getModelById(DEFAULT_MODEL_ID);
  const selectableModels = getModelsByMode(
    'chat',
    customModels,
    liveFetchedModels
  );
  const pinCount = (pinnedContextByThread?.[threadId] ?? []).length;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          ref={scrollContainerRef}
          data-testid="thread-scroll-container"
          style={{ scrollbarGutter: 'stable' }}
          className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain px-4 pt-4 sm:px-6 sm:pt-6"
        >
          <div className="mx-auto mb-4 w-full max-w-3xl shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquare className="size-4 shrink-0 text-[var(--accent-primary)]" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold text-[var(--text-primary)]">
                {currentThread?.title ?? `Thread: ${threadId}`}
              </h1>
              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <span>Active model:</span>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label="Switch thread model"
                        className="h-5 gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                      />
                    }
                  >
                    {activeModelDef && (
                      <Image
                        src={activeModelDef.iconPath}
                        alt={activeModelDef.provider}
                        width={12}
                        height={12}
                        className="shrink-0"
                      />
                    )}
                    <span className="truncate">
                      {activeModelDef?.name ?? effectiveModelId}
                    </span>
                    <ChevronDown className="size-3 text-muted-foreground" />
                  </DropdownMenuTrigger>

                  <DropdownMenuContent align="start" className="w-64">
                    <DropdownMenuLabel>Switch Thread Model</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <div className="max-h-72 overflow-y-auto">
                      {selectableModels.map((model) => (
                        <DropdownMenuItem
                          key={model.id}
                          onClick={() =>
                            void switchModelWithHandoff(model.id, threadId)
                          }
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
                          {model.id === effectiveModelId && (
                            <Check className="size-3.5 text-primary" />
                          )}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {currentThread?.systemPrompt && (
              <Badge variant="secondary" className="text-[11px]">
                Thread Prompt Active
              </Badge>
            )}
            {pinCount > 0 && (
              <Badge variant="secondary" className="text-[11px]">
                {pinCount} Pinned Context
              </Badge>
            )}
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                const nextMode = mode === 'compare' ? 'chat' : 'compare';
                setMode(nextMode);
                toast.success(
                  nextMode === 'compare'
                    ? 'Switched to Compare Arena (multi-model side-by-side)'
                    : 'Switched to Live Stream (single-model chat)'
                );
              }}
              title="Click to toggle between Live Stream and Compare Arena"
              className="h-7 shrink-0 gap-1.5 border-[var(--border-hairline)] px-2 text-[11px] font-medium hover:border-[var(--accent-primary)]/50 hover:text-[var(--text-primary)]"
            >
              <Columns2 className="size-3 text-[var(--accent-primary)]" />
              <span>{mode === 'compare' ? 'Compare Arena' : 'Live Stream'}</span>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-label="Share or export thread"
                    className="h-7 gap-1 border-[var(--border-hairline)] px-2 text-[11px]"
                  >
                    <Share2 className="size-3" />
                    <span className="hidden sm:inline">Share</span>
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-[11px]">
                  Share &amp; Export Thread
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    try {
                      const res = await fetch('/api/threads/share', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          threadId,
                          enabled: true,
                          includeAttachments: false,
                        }),
                      });
                      if (res.ok) {
                        const data = (await res.json()) as {
                          shareToken?: string | null;
                        };
                        if (data.shareToken) {
                          const tokenUrl = `${window.location.origin}/share?token=${encodeURIComponent(data.shareToken)}`;
                          await navigator.clipboard.writeText(tokenUrl);
                          toast.success('Copied server-backed thread share link');
                          return;
                        }
                      }
                    } catch {
                      // Fall back to read-only URL snapshot if thread is unsaved locally
                    }
                    const encoded = encodeThreadSharePayload({
                      title: currentThread?.title ?? `Thread ${threadId}`,
                      messages: threadMessages,
                    });
                    const shareUrl = `${window.location.origin}/share?d=${encoded}`;
                    await navigator.clipboard.writeText(shareUrl);
                    toast.success('Copied read-only thread share link');
                  }}
                  className="gap-2 text-xs"
                >
                  <Link2 className="size-3.5" />
                  Copy Read-Only Link
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() =>
                    triggerThreadMarkdownExport({
                      title: currentThread?.title ?? `thread-${threadId}`,
                      messages: threadMessages,
                    })
                  }
                  className="gap-2 text-xs"
                >
                  <FileText className="size-3.5" />
                  Export Markdown (.md)
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    triggerThreadJsonExport({
                      title: currentThread?.title ?? `thread-${threadId}`,
                      threadId,
                      messages: threadMessages,
                    })
                  }
                  className="gap-2 text-xs"
                >
                  <Download className="size-3.5" />
                  Export JSON (.json)
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    const ok = triggerThreadPdfPrint({
                      title: currentThread?.title ?? `Thread ${threadId}`,
                      messages: threadMessages,
                    });
                    if (!ok) toast.error('Allow popups to export as PDF');
                  }}
                  className="gap-2 text-xs"
                >
                  <Printer className="size-3.5" />
                  Print / Save PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

          <MessageStream
            threadId={threadId}
            scrollContainerRef={scrollContainerRef}
            jumpOverlayContainer={jumpOverlayEl}
          />
        </div>

        {/* Non-scrolling overlay slot anchored cleanly just above the pinned composer */}
        <div
          ref={setJumpOverlayEl}
          className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-4"
        />
      </div>

      <div
        data-testid="composer-dock"
        className="relative z-20 shrink-0 border-t border-[var(--border-hairline)]/60 bg-[var(--bg-canvas)]/90 px-4 pb-4 pt-2 backdrop-blur-md sm:px-6 sm:pb-5"
      >
        <UnifiedComposer threadKey={threadId} />
      </div>
    </div>
  );
}
