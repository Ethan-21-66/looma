'use client';

import { memo } from 'react';
import Image from 'next/image';
import { Columns2, Loader2, Sparkles } from 'lucide-react';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from '../chat/CitationPills';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';

function SplitArenaViewImpl({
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
    !isStreaming &&
    !hasSynthesis &&
    readyColumns.length >= 2 &&
    Boolean(onSynthesize);

  return (
    <section aria-label="Split Compare Arena" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
          <Columns2 className="size-3.5 text-[var(--accent-primary)]" />
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-primary)]">
            Split Arena · {columns.length} Models
          </span>
        </div>

        {canSynthesize && (
          <Button
            type="button"
            size="sm"
            disabled={isSynthesizing}
            onClick={onSynthesize}
            className="h-7 gap-1.5 bg-[var(--accent-primary)] text-xs text-[var(--accent-ink)] hover:bg-[var(--accent-primary-hover)]"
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
          const modelDef = col.modelId
            ? getModelById(resolveActiveModelId(col.modelId))
            : undefined;
          const totalTokens = col.tokenUsage
            ? col.tokenUsage.promptTokens + col.tokenUsage.completionTokens
            : 0;

          return (
            <div
              key={col.id}
              data-testid={`arena-column-${col.modelId ?? col.id}`}
              className="flex flex-col rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
            >
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  {modelDef && (
                    <Image
                      src={modelDef.iconPath}
                      alt={modelDef.provider}
                      width={16}
                      height={16}
                      className="shrink-0"
                    />
                  )}
                  <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {modelDef?.name ?? col.modelId ?? 'Model'}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {col.fallbackInfo && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 font-mono text-[10px] text-amber-700 dark:text-amber-300"
                    >
                      Fallback
                    </Badge>
                  )}
                  {totalTokens > 0 && (
                    <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      {totalTokens} tok
                    </span>
                  )}
                  {isStreaming && !col.tokenUsage && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--accent-primary)]">
                      <span className="size-1.5 animate-pulse rounded-full bg-[var(--accent-primary)]" />
                      LIVE
                    </span>
                  )}
                </div>
              </div>

              <div className="flex-1 text-xs leading-relaxed text-[var(--text-primary)]">
                {col.content ? (
                  <MarkdownRenderer content={col.content} />
                ) : (
                  <span className="italic text-[var(--text-muted)]">
                    {isStreaming ? 'Streaming response…' : ''}
                  </span>
                )}
              </div>

              <CitationPills citations={col.citations} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export const SplitArenaView = memo(SplitArenaViewImpl);
