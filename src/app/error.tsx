'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';
import { ArrowLeft, ChevronDown, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LoomaMark } from '@/components/shell/LoomaMark';

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  const technicalDetails = [
    error.digest ? `Reference: ${error.digest}` : null,
    error.message ? error.message : null,
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm font-semibold tracking-tight text-[var(--text-primary)]"
          >
            <LoomaMark className="size-6" />
            <span>Looma</span>
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
        <div className="w-full rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Something went wrong
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            This section ran into a snag — click Reload to try again, or return
            to the homepage.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-fill-strong)] px-4 text-sm font-medium text-[var(--accent-ink)] transition-opacity hover:opacity-95"
            >
              <RotateCcw className="size-4" />
              <span>Reload</span>
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="size-4" />
              <span>Back to Home</span>
            </Link>
          </div>

          {technicalDetails && (
            <div className="mt-5 text-left">
              <div className="flex justify-center">
                <button
                  type="button"
                  aria-expanded={showDetails}
                  onClick={() => setShowDetails((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <span>Technical Details</span>
                  <ChevronDown
                    className={cn(
                      'size-3 transition-transform',
                      !showDetails && '-rotate-90'
                    )}
                  />
                </button>
              </div>
              {showDetails && (
                <pre className="mt-2 max-h-32 overflow-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-[11px] whitespace-pre-wrap break-all text-[var(--text-secondary)]">
                  {technicalDetails}
                </pre>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
