'use client';

import Link from 'next/link';
import { AlertTriangle, RefreshCw, RotateCcw, Settings, X } from 'lucide-react';
import { getModelById } from '@/lib/ai/registry';
import { Button } from '@/components/ui/button';
import type { ErrorFallbackInfo } from '@/types/ai';

export function ErrorFallbackBanner({
  fallbackInfo,
  errorMessage,
  onRetry,
  onDismissFallback,
  onDismissError,
}: {
  fallbackInfo?: ErrorFallbackInfo | null;
  errorMessage?: string | null;
  onRetry?: () => void;
  onDismissFallback?: () => void;
  onDismissError?: () => void;
}) {
  if (!fallbackInfo && !errorMessage) return null;

  return (
    <div className="mx-auto mb-3 w-full max-w-3xl space-y-2">
      {fallbackInfo && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300"
        >
          <div className="flex min-w-0 items-center gap-2">
            <RefreshCw className="size-3.5 shrink-0" />
            <span className="truncate">
              Fell back from{' '}
              <strong>
                {getModelById(fallbackInfo.requestedModelId)?.name ??
                  fallbackInfo.requestedModelId}
              </strong>{' '}
              to{' '}
              <strong>
                {getModelById(fallbackInfo.resolvedModelId)?.name ??
                  fallbackInfo.resolvedModelId}
              </strong>{' '}
              — reason: {fallbackInfo.reason}
            </span>
          </div>
          {onDismissFallback && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onDismissFallback}
              aria-label="Dismiss fallback notice"
            >
              <X className="size-3.5" />
            </Button>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span className="break-words">{errorMessage}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onRetry && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onRetry}
                className="h-7 gap-1 border-destructive/40 px-2.5 text-xs text-destructive hover:bg-destructive/15"
              >
                <RotateCcw className="size-3" />
                Retry
              </Button>
            )}
            <Link
              href="/settings"
              className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
            >
              <Settings className="size-3" />
              API Keys
            </Link>
            {onDismissError && (
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={onDismissError}
                aria-label="Dismiss error"
              >
                <X className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
