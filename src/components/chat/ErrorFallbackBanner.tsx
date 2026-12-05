'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Clock,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldBan,
  WifiOff,
  X,
} from 'lucide-react';
import { classifyStreamError } from '@/lib/ai/error-classify';
import { getModelById } from '@/lib/ai/registry';
import { Button } from '@/components/ui/button';
import type { ErrorFallbackInfo } from '@/types/ai';

function RateLimitCountdown({ seconds }: { seconds: number }) {
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    const id = window.setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-200">
      <Clock className="size-2.5" />
      {remaining > 0 ? `Retry in ${remaining}s` : 'Cooldown elapsed — ready to retry'}
    </span>
  );
}

export function ErrorFallbackBanner({
  fallbackInfo,
  errorMessage,
  requestId,
  onRetry,
  onDismissFallback,
  onDismissError,
}: {
  fallbackInfo?: ErrorFallbackInfo | null;
  errorMessage?: string | null;
  requestId?: string | null;
  onRetry?: () => void;
  onDismissFallback?: () => void;
  onDismissError?: () => void;
}) {
  if (!fallbackInfo && !errorMessage) return null;

  const classified = errorMessage ? classifyStreamError(errorMessage) : null;
  const displayRequestId = requestId ?? fallbackInfo?.requestId ?? null;
  const ErrorIcon =
    classified?.kind === 'network'
      ? WifiOff
      : classified?.kind === 'auth_invalid' || classified?.kind === 'quota_exceeded'
        ? KeyRound
        : classified?.kind === 'content_filter'
          ? ShieldBan
          : AlertTriangle;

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
              {fallbackInfo.reason.startsWith('Switched to ') ? (
                fallbackInfo.reason
              ) : (
                <>
                  Switched to{' '}
                  <strong>
                    {getModelById(fallbackInfo.resolvedModelId)?.name ??
                      fallbackInfo.resolvedModelId}
                  </strong>{' '}
                  (from{' '}
                  {getModelById(fallbackInfo.requestedModelId)?.name ??
                    fallbackInfo.requestedModelId}
                  ) — {fallbackInfo.reason}
                </>
              )}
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

      {errorMessage && classified && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-destructive/35 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <ErrorIcon className="size-3.5 shrink-0" />
              <span>{classified.title}</span>
              {classified.kind === 'rate_limit' &&
                typeof classified.retryAfterSeconds === 'number' && (
                  <RateLimitCountdown
                    key={errorMessage}
                    seconds={classified.retryAfterSeconds}
                  />
                )}
            </div>
            <p className="break-words text-[11px] opacity-90">
              {classified.description}
            </p>
            {displayRequestId && (
              <p className="font-mono text-[10px] tabular-nums opacity-75">
                requestId: {displayRequestId}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onRetry && classified.suggestRetry !== false && (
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
              href="/settings?tab=keys"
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
