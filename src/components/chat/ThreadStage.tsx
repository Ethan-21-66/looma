'use client';

import { useEffect } from 'react';
import Image from 'next/image';
import { Check, ChevronDown, Columns2, MessageSquare } from 'lucide-react';
import {
  DEFAULT_MODEL_ID,
  getModelById,
  getModelsByMode,
  resolveActiveModelId,
} from '@/lib/ai/registry';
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
  const {
    activeModel,
    customModels,
    liveFetchedModels,
    threads,
    mode,
    pinnedContextByThread,
    setActiveThreadId,
    setActiveModel,
    switchModelWithHandoff,
  } = useWorkspaceStore();

  const currentThread = threads.find((t) => t.id === threadId);

  useEffect(() => {
    setActiveThreadId(threadId);
    if (currentThread?.activeModel) {
      setActiveModel(resolveActiveModelId(currentThread.activeModel));
    }
  }, [currentThread?.activeModel, setActiveModel, setActiveThreadId, threadId]);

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
    <div className="flex flex-1 flex-col justify-between p-4 sm:p-6">
      <div className="mx-auto mb-4 w-full max-w-3xl">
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
            <Badge variant="outline" className="shrink-0 gap-1 text-xs">
              <Columns2 className="size-3" />
              {mode === 'compare' ? 'Compare Arena' : 'Live Stream'}
            </Badge>
          </div>
        </div>
      </div>

      <MessageStream threadId={threadId} />

      <div className="pt-2">
        <UnifiedComposer threadKey={threadId} />
      </div>
    </div>
  );
}
