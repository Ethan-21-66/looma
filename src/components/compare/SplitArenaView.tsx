'use client';

import Image from 'next/image';
import { Columns2, Loader2, Sparkles } from 'lucide-react';
import { getModelById } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from '../chat/CitationPills';

export function SplitArenaView({
  columns,
  isStreaming = false,
  isSynthesizing = false,
  hasSynthesis = false,
  onSynthesize,
}: {
  columns: UnifiedMessage[];
  isStreaming?: boolean;
  isSynthesizing?: boolean;
  hasSynthesis?: boolean;
  onSynthesize?: () => void;
}) {
  if (columns.length === 0) return null;

  const readyColumns = columns.filter((col) => col.content.trim().length > 0);
  const canSynthesize =
    !isStreaming && !hasSynthesis && readyColumns.length >= 2 && Boolean(onSynthesize);

  return (
    <section aria-label="Split Compare Arena" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Columns2 className="size-3.5 text-primary" />
          <span className="font-medium text-foreground">
            Split Arena ({columns.length} models)
          </span>
        </div>

        {canSynthesize && (
          <Button
            type="button"
            size="sm"
            variant="default"
            disabled={isSynthesizing}
            onClick={onSynthesize}
            className="h-7 gap-1.5 text-xs"
          >
            {isSynthesizing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            <span>
              {isSynthesizing ? 'Synthesizing…' : 'Synthesize Best Answer'}
            </span>
          </Button>
        )}
      </div>

      <div
        className={cn(
          'grid gap-3',
          columns.length === 2
            ? 'grid-cols-1 md:grid-cols-2'
            : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
        )}
      >
        {columns.map((col) => {
          const modelDef = col.modelId ? getModelById(col.modelId) : undefined;
          const totalTokens = col.tokenUsage
            ? col.tokenUsage.promptTokens + col.tokenUsage.completionTokens
            : 0;

          return (
            <div
              key={col.id}
              data-testid={`arena-column-${col.modelId ?? col.id}`}
              className="flex flex-col rounded-2xl border border-border bg-card p-3.5 shadow-xs"
            >
              <div className="mb-2 flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                <div className="flex items-center gap-2 min-w-0">
                  {modelDef && (
                    <Image
                      src={modelDef.iconPath}
                      alt={modelDef.provider}
                      width={16}
                      height={16}
                      className="shrink-0"
                    />
                  )}
                  <span className="truncate text-xs font-semibold">
                    {modelDef?.name ?? col.modelId ?? 'Model'}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  {col.fallbackInfo && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                    >
                      Fallback
                    </Badge>
                  )}
                  {totalTokens > 0 && (
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {totalTokens} tok
                    </span>
                  )}
                  {isStreaming && !col.tokenUsage && (
                    <Badge variant="secondary" className="animate-pulse text-[10px]">
                      Live
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex-1 whitespace-pre-wrap text-xs leading-relaxed text-foreground">
                {col.content || (isStreaming ? 'Streaming response…' : '')}
              </div>

              <CitationPills citations={col.citations} />
            </div>
          );
        })}
      </div>
    </section>
  );
}
