'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useClerk, useUser } from '@clerk/nextjs';
import { LogOut, Settings, Terminal } from 'lucide-react';

export function ShowcaseAccountMenu() {
  const { isLoaded, isSignedIn, user } = useUser();
  const { signOut } = useClerk();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    const handlePointerDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  if (!isLoaded || !isSignedIn) {
    return null;
  }

  const email = user?.primaryEmailAddress?.emailAddress?.trim() || null;
  const displayName =
    user?.firstName?.trim() || user?.username?.trim() || email || null;
  const initial = (displayName?.[0] ?? 'U').toUpperCase();

  return (
    <div
      ref={containerRef}
      data-testid="showcase-user-avatar"
      className="relative"
    >
      {/* Circular theme-tokenized avatar (surface + 1px hairline + monospace initial, never Clerk default blue) */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={
          displayName ? `Account menu for ${displayName}` : 'Account menu'
        }
        data-testid="showcase-avatar-trigger"
        className="inline-flex size-8 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <span>{initial}</span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account actions"
          data-testid="showcase-avatar-menu"
          className="absolute right-0 z-40 mt-2 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-1.5 text-left opacity-100 shadow-[var(--shadow-popover)]"
        >
          {(displayName || email) && (
            <div className="border-b border-[var(--border-hairline)] px-2.5 py-2">
              {displayName && (
                <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                  {displayName}
                </div>
              )}
              {email && email !== displayName && (
                <div className="mt-0.5 truncate font-mono text-[10.5px] text-[var(--text-muted)]">
                  {email}
                </div>
              )}
            </div>
          )}

          <div className="mt-1 flex flex-col gap-0.5">
            <Link
              role="menuitem"
              href="/workspace"
              onClick={() => setOpen(false)}
              className="flex min-h-[34px] items-center gap-2 rounded-md px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <Terminal className="size-3.5 text-[var(--accent-primary)]" />
              <span>Workspace</span>
            </Link>

            <Link
              role="menuitem"
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex min-h-[34px] items-center gap-2 rounded-md px-2.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <Settings className="size-3.5 text-[var(--text-secondary)]" />
              <span>Settings</span>
            </Link>

            <button
              role="menuitem"
              type="button"
              onClick={() => {
                setOpen(false);
                void signOut({ redirectUrl: '/' });
              }}
              className="flex min-h-[34px] w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <LogOut className="size-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
