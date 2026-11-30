'use client';

import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { getModelById } from '@/lib/ai/registry';
import { Button } from '@/components/ui/button';
import type { ErrorFallbackInfo } from '@/types/ai';

export function ErrorFallbackBanner({
  fallbackInfo,
  errorMessage,
  onDismissFallback,
  onDismissError,
}: {
  fallbackInfo?: ErrorFallbackInfo | null;
  errorMessage?: string | null;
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
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw className="size-3.5 shrink-0" />
            <span className="truncate">
              Switched from{' '}
              <strong>
                {getModelById(fallbackInfo.requestedModelId)?.name ??
                  fallbackInfo.requestedModelId}
              </strong>{' '}
              to{' '}
              <strong>
                {getModelById(fallbackInfo.resolvedModelId)?.name ??
                  fallbackInfo.resolvedModelId}
              </strong>
              : {fallbackInfo.reason}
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
          className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="size-3.5 shrink-0" />
            <span className="truncate">{errorMessage}</span>
          </div>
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
      )}
    </div>
  );
}
