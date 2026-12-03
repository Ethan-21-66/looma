'use client';

import { useState } from 'react';
import { Check, Copy, Layers } from 'lucide-react';
import { getModelById, resolveActiveModelId } from '@/lib/ai/registry';
import { Button } from '@/components/ui/button';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from '../chat/CitationPills';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';

export function SynthesisCard({ message }: { message: UnifiedMessage }) {
  const [copied, setCopied] = useState(false);
  const modelDef = message.modelId
    ? getModelById(resolveActiveModelId(message.modelId))
    : undefined;
  const totalTokens = message.tokenUsage
    ? message.tokenUsage.promptTokens + message.tokenUsage.completionTokens
    : 0;

  const handleCopy = async () => {
    if (!message.content) return;
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <section
      aria-label="Synthesized best answer"
      className="rounded-2xl border border-[var(--accent-primary)]/40 bg-[var(--bg-surface)] p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-2.5">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-ink)]">
            <Layers className="size-3.5" />
          </div>
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Synthesized Best Answer
          </span>
          <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
            {modelDef?.name ?? message.modelId ?? 'Synthesizer'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {totalTokens > 0 && (
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              {totalTokens} tok
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => void handleCopy()}
            aria-label="Copy synthesized answer"
          >
            {copied ? (
              <Check
                className="size-3.5"
                style={{ color: 'var(--status-live)' }}
              />
            ) : (
              <Copy className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      <MarkdownRenderer content={message.content} />

      <CitationPills citations={message.citations} />
    </section>
  );
}
