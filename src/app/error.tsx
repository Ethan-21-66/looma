'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import * as Sentry from '@sentry/nextjs';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { LoomaMark } from '@/components/shell/LoomaMark';

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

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
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
            ERROR · RECOVERABLE VIEW
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Something interrupted this view.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            The incident was captured safely without exposing credentials. Try
            reloading this view or return to the homepage.
          </p>
          {error.digest && (
            <p className="mt-3 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              Ref: {error.digest}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-fill-strong)] px-4 text-sm font-medium text-[var(--accent-ink)] transition-opacity hover:opacity-95"
            >
              <RotateCcw className="size-4" />
              <span>Try Again</span>
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <ArrowLeft className="size-4" />
              <span>Back to Home</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
