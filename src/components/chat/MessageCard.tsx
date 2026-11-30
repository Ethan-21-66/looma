'use client';

import { useState } from 'react';
import Image from 'next/image';
import {
  Check,
  Copy,
  FileText,
  ImageIcon,
  RefreshCw,
  Sparkles,
  User,
} from 'lucide-react';
import { MODEL_CATALOG, getModelById } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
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
import type { UnifiedMessage } from '@/types/ai';
import { CitationPills } from './CitationPills';

export function MessageCard({
  message,
  isStreaming = false,
  onRegenerate,
}: {
  message: UnifiedMessage;
  isStreaming?: boolean;
  onRegenerate?: (targetModelId: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const isUser = message.role === 'user';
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

  if (isUser) {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {message.attachments.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1.5">
            {message.attachments.map((att, idx) => (
              <Badge
                key={`${att.storagePath}-${idx}`}
                variant="secondary"
                className="gap-1 text-[11px]"
              >
                {att.type.startsWith('image/') ? (
                  <ImageIcon className="size-3 text-primary" />
                ) : (
                  <FileText className="size-3 text-primary" />
                )}
                <span>{att.name}</span>
                {att.chunkCount ? (
                  <span className="font-mono text-[10px] opacity-70">
                    ({att.chunkCount} chunks)
                  </span>
                ) : null}
              </Badge>
            ))}
          </div>
        )}
        <div className="flex max-w-[85%] items-start gap-2.5 rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground shadow-xs">
          <User className="mt-0.5 size-4 shrink-0 opacity-80" />
          <div className="whitespace-pre-wrap leading-relaxed">
            {message.content}
          </div>
        </div>
      </div>
    );
  }

  return (
    <article className="group rounded-2xl border border-border bg-card p-4 shadow-xs transition-colors">
      {/* Header: Model Badge + Fallback + Actions */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {modelDef ? (
            <Image
              src={modelDef.iconPath}
              alt={modelDef.provider}
              width={16}
              height={16}
              className="shrink-0"
            />
          ) : (
            <Sparkles className="size-4 text-primary" />
          )}
          <span className="text-xs font-semibold">
            {modelDef?.name ?? message.modelId ?? 'Assistant'}
          </span>

          {message.fallbackInfo && (
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
            >
              Fallback
            </Badge>
          )}

          {isStreaming && (
            <Badge variant="secondary" className="animate-pulse text-[10px]">
              Streaming…
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1">
          {totalTokens > 0 && (
            <span className="mr-1 font-mono text-[11px] text-muted-foreground">
              {totalTokens} tok · $
              {message.tokenUsage!.estimatedCostUsd.toFixed(4)}
            </span>
          )}

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleCopy}
            disabled={!message.content}
            aria-label="Copy message"
            title="Copy message"
          >
            {copied ? (
              <Check className="size-3.5 text-emerald-500" />
            ) : (
              <Copy className="size-3.5" />
            )}
          </Button>

          {onRegenerate && (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={isStreaming}
                    aria-label="Regenerate with model"
                    className="h-6 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                  />
                }
              >
                <RefreshCw className="size-3" />
                <span className="hidden sm:inline">Regenerate with…</span>
              </DropdownMenuTrigger>

              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Regenerate with…</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {MODEL_CATALOG.filter((m) => m.modes.includes('chat')).map(
                  (model) => (
                    <DropdownMenuItem
                      key={model.id}
                      onClick={() => onRegenerate(model.id)}
                      className="flex items-center gap-2 text-xs"
                    >
                      <Image
                        src={model.iconPath}
                        alt={model.provider}
                        width={14}
                        height={14}
                      />
                      <span className="flex-1 truncate">{model.name}</span>
                    </DropdownMenuItem>
                  )
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* Message Body */}
      <div
        className={cn(
          'whitespace-pre-wrap text-sm leading-relaxed text-foreground',
          !message.content && isStreaming && 'text-muted-foreground italic'
        )}
      >
        {message.content || (isStreaming ? 'Thinking…' : '')}
      </div>

      <CitationPills citations={message.citations} />
    </article>
  );
}
