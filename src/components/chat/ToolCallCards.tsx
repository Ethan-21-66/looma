'use client';

import { memo, useState } from 'react';
import {
  ChevronDown,
  FileSearch,
  Globe,
  Layers,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ToolCallRecord } from '@/types/ai';

function getToolIcon(kind: ToolCallRecord['kind']) {
  if (kind === 'web_search') return Globe;
  if (kind === 'canvas_update') return Layers;
  return FileSearch;
}

function ToolCallCardsImpl({ toolCalls }: { toolCalls?: ToolCallRecord[] }) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  if (!toolCalls || toolCalls.length === 0) return null;

  return (
    <div
      aria-label="Tool call activity"
      className="mb-3 space-y-1.5"
    >
      {toolCalls.map((card) => {
        const Icon = getToolIcon(card.kind);
        const hasDetails = Boolean(card.details && card.details.length > 0);
        const isExpanded = Boolean(expandedIds[card.id]);
        return (
          <div
            key={card.id}
            className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 text-xs"
          >
            <button
              type="button"
              disabled={!hasDetails}
              aria-expanded={hasDetails ? isExpanded : undefined}
              onClick={() =>
                hasDetails &&
                setExpandedIds((prev) => ({
                  ...prev,
                  [card.id]: !prev[card.id],
                }))
              }
              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Icon className="size-3.5 shrink-0 text-[var(--accent-primary)]" />
                <span className="font-semibold text-[var(--text-primary)]">
                  {card.title}
                </span>
                <span className="truncate text-[var(--text-secondary)]">
                  · {card.summary}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[var(--text-muted)]">
                  {card.status}
                </span>
                {hasDetails && (
                  <ChevronDown
                    className={cn(
                      'size-3.5 text-[var(--text-muted)] transition-transform duration-150',
                      !isExpanded && '-rotate-90'
                    )}
                  />
                )}
              </span>
            </button>
            {hasDetails && isExpanded && (
              <ul className="space-y-1 border-t border-[var(--border-hairline)] px-3 py-2 font-mono text-[11px] text-[var(--text-secondary)]">
                {card.details!.map((detail, idx) => (
                  <li key={idx} className="truncate">
                    • {detail}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

export const ToolCallCards = memo(ToolCallCardsImpl);
