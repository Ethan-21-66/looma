'use client';

import { type ReactNode, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useTheme } from 'next-themes';
import { ArrowLeft, Moon, Sun } from 'lucide-react';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { syncThemePreference } from '@/stores/useWorkspaceStore';

const emptySubscribe = () => () => {};

export const LOOMA_CLERK_APPEARANCE = {
  variables: {
    colorPrimary: 'var(--accent-fill-strong)',
    colorBackground: 'var(--bg-surface)',
    colorInputBackground: 'var(--bg-canvas)',
    colorText: 'var(--text-primary)',
    colorTextSecondary: 'var(--text-secondary)',
    colorInputText: 'var(--text-primary)',
    colorDanger: '#DC2626',
    borderRadius: '10px',
    fontFamily: 'var(--font-geist-sans), system-ui, sans-serif',
  },
  elements: {
    cardBox: 'shadow-none border border-[var(--border-strong)] rounded-[14px]',
    card: 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-none',
    headerTitle: 'text-[var(--text-primary)] font-semibold tracking-tight',
    headerSubtitle: 'text-[var(--text-secondary)] text-sm',
    socialButtonsBlockButton:
      'border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shadow-none min-h-[44px]',
    formFieldLabel: 'text-[var(--text-secondary)] text-xs font-medium',
    formFieldInput:
      'border border-[var(--border-strong)] !bg-[var(--bg-canvas)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] min-h-[44px] focus:ring-2 focus:ring-[var(--accent-primary)]',
    formButtonPrimary:
      'bg-[var(--accent-fill-strong)] text-[var(--accent-ink)] hover:opacity-95 shadow-none min-h-[44px] font-medium',
    footerActionLink:
      'text-[var(--accent-text)] hover:underline font-medium',
    dividerLine: 'bg-[var(--border-hairline)]',
    dividerText: 'text-[var(--text-muted)] font-mono text-[11px] uppercase',
  },
} as const;

export function AuthShell({
  eyebrow,
  title,
  subtitle,
  children,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const isDark = mounted ? resolvedTheme !== 'light' : true;

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    setTheme(next);
    syncThemePreference(next);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm font-semibold tracking-tight text-[var(--text-primary)] transition-opacity hover:opacity-85"
          >
            <LoomaMark className="size-6" />
            <span>Looma</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                isDark
                  ? 'Switch to Warm Paper (Light)'
                  : 'Switch to Obsidian Studio (Dark)'
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[36px]"
            >
              {isDark ? (
                <Sun className="size-3.5 text-[var(--accent-primary)]" />
              ) : (
                <Moon className="size-3.5 text-[var(--accent-primary)]" />
              )}
              <span className="hidden sm:inline">
                {isDark ? 'Warm Paper' : 'Obsidian'}
              </span>
            </button>

            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:min-h-[36px]"
            >
              <ArrowLeft className="size-3.5" />
              <span>Home</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6">
        <div className="mb-6 w-full text-center">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
            {eyebrow}
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {title}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
            {subtitle}
          </p>
        </div>

        <div className="flex w-full justify-center">{children}</div>
      </main>
    </div>
  );
}
