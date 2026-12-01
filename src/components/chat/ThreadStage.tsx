'use client';

import { useEffect } from 'react';
import { Columns2, MessageSquare } from 'lucide-react';
import { MessageStream } from '@/components/chat/MessageStream';
import { UnifiedComposer } from '@/components/chat/UnifiedComposer';
import { Badge } from '@/components/ui/badge';
import { getModelById } from '@/lib/ai/registry';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

export function ThreadStage({ threadId }: { threadId: string }) {
  const { activeModel, customModels, threads, setActiveThreadId } =
    useWorkspaceStore();

  useEffect(() => {
    setActiveThreadId(threadId);
  }, [setActiveThreadId, threadId]);

  const currentThread = threads.find((t) => t.id === threadId);
  const activeModelDef = getModelById(activeModel, customModels);

  return (
    <div className="flex flex-1 flex-col justify-between p-4 sm:p-6">
      <div className="mx-auto mb-4 w-full max-w-3xl">
        <div className="flex items-center justify-between rounded-xl border border-border bg-card px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquare className="size-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold">
                {currentThread?.title ?? `Thread: ${threadId}`}
              </h1>
              <p className="text-xs text-muted-foreground">
                Active model: {activeModelDef?.name ?? activeModel}
              </p>
            </div>
          </div>
          <Badge variant="outline" className="shrink-0 gap-1 text-xs">
            <Columns2 className="size-3" />
            Live Stream
          </Badge>
        </div>
      </div>

      <MessageStream threadId={threadId} />

      <div className="pt-2">
        <UnifiedComposer threadKey={threadId} />
      </div>
    </div>
  );
}
