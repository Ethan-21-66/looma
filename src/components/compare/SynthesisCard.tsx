'use client';

import { useState } from 'react';
import { Check, Copy, Sparkles } from 'lucide-react';
import { getModelById } from '@/lib/ai/registry';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from '../chat/CitationPills';

export function SynthesisCard({ message }: { message: UnifiedMessage }) {
  const [copied, setCopied] = useState(false);
  const modelDef = message.modelId ? getModelById(message.modelId) : undefined;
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
      className="rounded-2xl border border-primary/40 bg-primary/5 p-4 shadow-sm"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Sparkles className="size-3.5" />
          </div>
          <span className="text-xs font-semibold text-foreground">
            Synthesized Best Answer
          </span>
          <Badge variant="secondary" className="text-[10px]">
            {modelDef?.name ?? message.modelId ?? 'Synthesizer'}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          {totalTokens > 0 && (
            <span className="font-mono text-[11px] text-muted-foreground">
              {totalTokens} tok
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleCopy}
            aria-label="Copy synthesized answer"
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-500" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </Button>
        </div>
      </div>

      <div className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">
        {message.content}
      </div>

      <CitationPills citations={message.citations} />
    </section>
  );
}
