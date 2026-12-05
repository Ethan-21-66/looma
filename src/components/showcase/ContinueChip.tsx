'use client';

import Link from 'next/link';
import { useUser } from '@clerk/nextjs';
import { ArrowUpRight } from 'lucide-react';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const DEFAULT_TITLE_PATTERN =
  /^(new (chat|thread|conversation)|untitled( thread)?|hi|hello|test)$/i;

function formatRelativeTime(isoDate?: string): string | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return `${Math.floor(diffDay / 30)}mo ago`;
}

export function ContinueChip() {
  const { isLoaded, isSignedIn, user } = useUser();
  const activeThreadId = useWorkspaceStore((s) => s.activeThreadId);
  const threads = useWorkspaceStore((s) => s.threads);

  if (!isLoaded || !isSignedIn) {
    return null;
  }

  const recentThread =
    (activeThreadId
      ? threads.find((t) => t.id === activeThreadId)
      : undefined) ?? threads[0];

  const identity =
    user?.firstName?.trim() ||
    user?.username?.trim() ||
    user?.primaryEmailAddress?.emailAddress?.trim() ||
    null;
  const href = recentThread ? `/c/${recentThread.id}` : '/workspace';
  const relativeTime = recentThread
    ? formatRelativeTime(recentThread.updatedAt)
    : null;

  const rawTitle = recentThread?.title?.trim() ?? '';
  const hasMeaningfulTitle =
    rawTitle.length >= 4 && !DEFAULT_TITLE_PATTERN.test(rawTitle);

  return (
    <div className="mt-4 flex justify-center">
      <Link
        href={href}
        data-testid="continue-where-left-off"
        title={
          identity
            ? `Signed in as ${identity}`
            : 'Continue in Looma workspace'
        }
        className="group inline-flex max-w-full items-center gap-1.5 rounded-sm px-2 py-1 font-mono text-[11.5px] text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
      >
        <span
          aria-hidden="true"
          className="size-1.5 shrink-0 rounded-full bg-[var(--status-live)]"
        />
        {recentThread ? (
          <>
            <span className="shrink-0 text-[var(--text-muted)]">Continue:</span>
            <span className="max-w-[180px] truncate font-medium text-[var(--text-primary)] sm:max-w-[280px]">
              {hasMeaningfulTitle ? rawTitle : 'your last thread'}
            </span>
            {relativeTime && (
              <span className="shrink-0 whitespace-nowrap tabular-nums text-[var(--text-muted)]">
                · {relativeTime}
              </span>
            )}
          </>
        ) : (
          <span className="font-medium text-[var(--text-primary)]">
            Continue to workspace
          </span>
        )}
        <ArrowUpRight className="size-3.5 shrink-0 text-[var(--accent-primary)] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </Link>
    </div>
  );
}
