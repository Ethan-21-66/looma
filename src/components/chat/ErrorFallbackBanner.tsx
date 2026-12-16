'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Clock,
  Copy,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldBan,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatFriendlyFallbackMessage,
  parseRawErrorMessage,
  stripJsonAndStackTraces,
  toUserFriendlyError,
} from '@/lib/ai/error-classify';
import { getModelById } from '@/lib/ai/registry';
import { cn } from '@/lib/utils';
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
  rawErrorDetails,
  requestId,
  onRetry,
  onSwitchModel,
  onDismissFallback,
  onDismissError,
}: {
  fallbackInfo?: ErrorFallbackInfo | null;
  errorMessage?: string | null;
  rawErrorDetails?: string | null;
  requestId?: string | null;
  onRetry?: () => void;
  onSwitchModel?: () => void;
  onDismissFallback?: () => void;
  onDismissError?: () => void;
}) {
  const [showFallbackDetails, setShowFallbackDetails] = useState(false);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const reportedRef = useRef<Set<string>>(new Set());

  const fallbackRawDetails =
    fallbackInfo?.rawError ??
    (fallbackInfo?.reason && /\{|\\n|\n|at\s+\S+/i.test(fallbackInfo.reason)
      ? fallbackInfo.reason
      : undefined);

  const classified = errorMessage ? toUserFriendlyError(errorMessage) : null;
  const errorRawDetails = rawErrorDetails || classified?.rawDetails || undefined;

  // Report raw provider errors / fallback failures to Sentry once per unique payload
  useEffect(() => {
    const rawToReport = fallbackRawDetails || errorRawDetails;
    if (!rawToReport || reportedRef.current.has(rawToReport)) return;
    reportedRef.current.add(rawToReport);
    try {
      Sentry.captureMessage('Looma AI provider error/fallback', {
        level: fallbackInfo ? 'warning' : 'error',
        extra: {
          rawError: rawToReport.slice(0, 2000),
          requestedModelId: fallbackInfo?.requestedModelId,
          resolvedModelId: fallbackInfo?.resolvedModelId,
          failureCode: fallbackInfo?.failureCode ?? classified?.code,
          requestId: requestId ?? fallbackInfo?.requestId,
        },
      });
    } catch {
      // Sentry may be disabled in dev/test
    }
  }, [
    fallbackRawDetails,
    errorRawDetails,
    fallbackInfo,
    classified?.code,
    requestId,
  ]);

  if (!fallbackInfo && !errorMessage) return null;

  const displayRequestId = requestId ?? fallbackInfo?.requestId ?? null;
  const technicalErrorDetails = [
    displayRequestId ? `Reference ID: ${displayRequestId}` : null,
    errorRawDetails ?? null,
  ]
    .filter(Boolean)
    .join('\n');
  const ErrorIcon =
    classified?.kind === 'network'
      ? WifiOff
      : classified?.kind === 'key_missing' ||
          classified?.kind === 'auth_invalid' ||
          classified?.kind === 'quota_exceeded'
        ? KeyRound
        : classified?.kind === 'content_filter'
          ? ShieldBan
          : AlertTriangle;

  const failedModelName =
    getModelById(fallbackInfo?.failedModelId ?? fallbackInfo?.requestedModelId ?? '')
      ?.name ??
    fallbackInfo?.failedModelId ??
    fallbackInfo?.requestedModelId ??
    'Primary model';
  const resolvedModelName =
    getModelById(fallbackInfo?.resolvedModelId ?? '')?.name ??
    fallbackInfo?.resolvedModelId ??
    'Fallback model';

  const hasTechnicalFallbackReason = Boolean(
    fallbackInfo?.reason &&
      /\{|\\n|\n|upstream|5xx|\b(400|401|402|403|404|429|500|502|503|504)\b|\bBYOK\b|\bJWT\b|\bSSE\b|requestId/i.test(
        fallbackInfo.reason
      )
  );
  const friendlyFallbackText = fallbackInfo
    ? fallbackInfo.reason && !hasTechnicalFallbackReason
      ? stripJsonAndStackTraces(fallbackInfo.reason)
      : formatFriendlyFallbackMessage({
          failedModelName,
          resolvedModelName,
          failureCode:
            fallbackInfo.failureCode ??
            parseRawErrorMessage(fallbackInfo.rawError ?? fallbackInfo.reason).code,
          rawError: fallbackInfo.rawError ?? fallbackInfo.reason,
          restarted: fallbackInfo.restarted,
          capabilityWarning: fallbackInfo.capabilityWarning,
        })
    : '';

  const copyRawText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success('Copied error details');
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      toast.error('Failed to copy details');
    }
  };

  const handleSwitchModel = () => {
    if (onSwitchModel) {
      onSwitchModel();
      return;
    }
    if (typeof document !== 'undefined') {
      const pickerBtn = document.querySelector<HTMLButtonElement>(
        '[data-tour="model-picker"]'
      );
      pickerBtn?.click();
    }
  };

  return (
    // Zero-height sticky overlay so appearing banners NEVER push the thread layout down
    <div className="pointer-events-none sticky top-2 z-30 mx-auto h-0 w-full max-w-3xl overflow-visible">
      <div className="pointer-events-auto space-y-2">
        {fallbackInfo && (
          <div
            role="status"
            className="mx-auto max-w-2xl rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 px-3 py-2 text-xs text-[var(--text-secondary)] shadow-md backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <RefreshCw className="size-3.5 shrink-0 text-[var(--text-muted)]" />
                <span className="truncate font-medium text-[var(--text-primary)]">
                  {friendlyFallbackText}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {fallbackRawDetails && (
                  <button
                    type="button"
                    aria-expanded={showFallbackDetails}
                    onClick={() => setShowFallbackDetails((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <span>Details</span>
                    <ChevronDown
                      className={cn(
                        'size-3 transition-transform',
                        !showFallbackDetails && '-rotate-90'
                      )}
                    />
                  </button>
                )}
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
            </div>

            {showFallbackDetails && fallbackRawDetails && (
              <div className="mt-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 p-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Technical Details
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyRawText('fallback', fallbackRawDetails)}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    {copiedKey === 'fallback' ? (
                      <Check className="size-3 text-[var(--status-live)]" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    <span>{copiedKey === 'fallback' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-[var(--text-secondary)]">
                  {fallbackRawDetails}
                </pre>
              </div>
            )}
          </div>
        )}

        {errorMessage && classified && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/40 bg-[var(--bg-surface)]/95 px-3.5 py-2.5 text-xs text-destructive shadow-lg backdrop-blur-md"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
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
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {technicalErrorDetails && (
                  <button
                    type="button"
                    aria-expanded={showErrorDetails}
                    onClick={() => setShowErrorDetails((v) => !v)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-destructive/30 bg-destructive/10 px-2 font-mono text-[10px] font-medium text-destructive hover:bg-destructive/15"
                  >
                    <span>Details</span>
                    <ChevronDown
                      className={cn(
                        'size-3 transition-transform',
                        !showErrorDetails && '-rotate-90'
                      )}
                    />
                  </button>
                )}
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
                {classified.suggestSwitchModel && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSwitchModel}
                    className="h-7 gap-1 border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    <ArrowLeftRight className="size-3" />
                    Switch Model
                  </Button>
                )}
                {classified.suggestKeys && (
                  <Link
                    href="/settings?tab=keys"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <Settings className="size-3" />
                    API Keys
                  </Link>
                )}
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

            {showErrorDetails && technicalErrorDetails && (
              <div className="mt-2 rounded-lg border border-destructive/25 bg-[var(--bg-canvas)]/90 p-2">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Technical Details
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyRawText('error', technicalErrorDetails)
                    }
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    {copiedKey === 'error' ? (
                      <Check className="size-3 text-[var(--status-live)]" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    <span>{copiedKey === 'error' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] text-[var(--text-secondary)]">
                  {technicalErrorDetails}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
