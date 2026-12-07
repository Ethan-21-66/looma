import Link from 'next/link';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { LoomaMark } from '@/components/shell/LoomaMark';

export default function NotFound() {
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
          <Link
            href="/workspace"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[36px]"
          >
            <span>Open Console</span>
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
        <div className="w-full rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-8">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
            404 · ROUTE NOT FOUND
          </p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            This page does not exist.
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
            The link may have moved or expired. Return to the showcase or open
            your workspace directly.
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/workspace"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-fill-strong)] px-4 text-sm font-medium text-[var(--accent-ink)] transition-opacity hover:opacity-95"
            >
              <span>Open Workspace</span>
              <ArrowUpRight className="size-4" />
            </Link>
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
