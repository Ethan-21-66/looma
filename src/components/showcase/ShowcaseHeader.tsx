'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { Show, SignInButton, useClerk, useUser } from '@clerk/nextjs';
import { useTheme } from 'next-themes';
import { ArrowUpRight, LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { subscribeRaf } from '@/lib/showcase/raf-scheduler';
import { subscribeShowcaseScrollSpy } from '@/lib/showcase/scroll-spy';
import { cn } from '@/lib/utils';
import { syncThemePreference } from '@/stores/useWorkspaceStore';
import { ShowcaseAccountMenu } from './ShowcaseAccountMenu';

const emptySubscribe = () => () => {};

const SECTION_ANCHORS = [
  { id: 'route', href: '#route', label: 'Route', num: '02' },
  { id: 'compare', href: '#compare', label: 'Compare', num: '03' },
  { id: 'canvas', href: '#canvas', label: 'Build', num: '04–05' },
  { id: 'control', href: '#control', label: 'Control', num: '06' },
  {
    id: 'live-console-preview',
    href: '#live-console-preview',
    label: 'Preview',
    num: '07',
  },
] as const;

function mapSpySectionToNavId(activeId: string): string {
  if (activeId === 'hero') return '';
  if (activeId === 'studio') return 'canvas'; // "Build" covers 04 Canvas + 05 Studio cleanly
  return activeId;
}

export function SegmentedThemeControl({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const activeTheme = mounted
    ? resolvedTheme === 'light'
      ? 'light'
      : 'dark'
    : null;

  const handleSelect = (
    nextTheme: 'dark' | 'light',
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (activeTheme === nextTheme) return;

    const applyTheme = () => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.heroSettled = 'true';
      }
      setTheme(nextTheme);
      syncThemePreference(nextTheme);
    };

    const reducedMotion =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.dataset.reducedMotion === 'true');
    const saveData =
      typeof navigator !== 'undefined' &&
      Boolean(
        (navigator as Navigator & { connection?: { saveData?: boolean } })
          .connection?.saveData
      );

    if (reducedMotion || saveData || typeof document === 'undefined') {
      applyTheme();
      return;
    }

    const docWithVt = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    if (typeof docWithVt.startViewTransition === 'function') {
      const rect = event.currentTarget.getBoundingClientRect();
      const originX = Math.round(rect.left + rect.width / 2);
      const originY = Math.round(rect.top + rect.height / 2);
      const maxRadius = Math.hypot(
        Math.max(originX, window.innerWidth - originX),
        Math.max(originY, window.innerHeight - originY)
      );

      const transition = docWithVt.startViewTransition(() => {
        applyTheme();
      });

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${originX}px ${originY}px)`,
                `circle(${Math.ceil(maxRadius)}px at ${originX}px ${originY}px)`,
              ],
            },
            {
              duration: 420,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {
          // Theme already applied; ignore interrupted transition
        });
      return;
    }

    // 250ms cross-fade fallback on main surfaces when View Transitions are unsupported
    document.documentElement.classList.add('theme-crossfade');
    applyTheme();
    window.setTimeout(() => {
      document.documentElement.classList.remove('theme-crossfade');
    }, 260);
  };

  return (
    <div
      role="group"
      aria-label="Color theme"
      data-testid="showcase-theme-toggle"
      className={cn(
        'inline-flex h-11 items-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0 lg:p-1',
        className
      )}
    >
      <button
        type="button"
        onClick={(e) => handleSelect('dark', e)}
        aria-pressed={activeTheme === 'dark'}
        aria-label="Switch to Obsidian dark theme"
        title="Obsidian (Dark)"
        data-testid="theme-option-dark"
        className={cn(
          'inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-[6px] px-2.5 font-mono text-[11px] font-medium transition-colors lg:h-9 lg:min-w-[36px]',
          activeTheme === 'dark'
            ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
            : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        )}
      >
        <Moon
          className={cn(
            'size-3.5 shrink-0',
            activeTheme === 'dark'
              ? 'text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)]'
          )}
          strokeWidth={1.75}
        />
        {!compact && <span className="hidden sm:inline">Obsidian</span>}
      </button>

      <button
        type="button"
        onClick={(e) => handleSelect('light', e)}
        aria-pressed={activeTheme === 'light'}
        aria-label="Switch to Warm Paper light theme"
        title="Warm Paper (Light)"
        data-testid="theme-option-light"
        className={cn(
          'inline-flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-[6px] px-2.5 font-mono text-[11px] font-medium transition-colors lg:h-9 lg:min-w-[36px]',
          activeTheme === 'light'
            ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
            : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
        )}
      >
        <Sun
          className={cn(
            'size-3.5 shrink-0',
            activeTheme === 'light'
              ? 'text-[var(--accent-primary)]'
              : 'text-[var(--text-muted)]'
          )}
          strokeWidth={1.75}
        />
        {!compact && <span className="hidden sm:inline">Warm Paper</span>}
      </button>
    </div>
  );
}

function HeaderAuthSlot() {
  const { isLoaded, isSignedIn } = useUser();

  if (!isLoaded) {
    return (
      <Link
        href="/sign-in"
        className="inline-flex h-11 w-[72px] shrink-0 items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        Sign in
      </Link>
    );
  }

  if (isSignedIn) {
    return (
      <div className="flex h-11 w-[72px] shrink-0 items-center justify-end">
        <ShowcaseAccountMenu />
      </div>
    );
  }

  return (
    <SignInButton mode="modal">
      <button
        type="button"
        className="inline-flex h-11 w-[72px] shrink-0 items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        Sign in
      </button>
    </SignInButton>
  );
}

function MobileMenuSignOutButton({ onDone }: { onDone: () => void }) {
  const { signOut } = useClerk();
  return (
    <button
      type="button"
      onClick={() => {
        onDone();
        void signOut({ redirectUrl: '/' });
      }}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
    >
      <LogOut className="size-3.5" />
      <span>Sign out</span>
    </button>
  );
}

export function ShowcaseHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('');
  const [scrolled, setScrolled] = useState(false);

  const navRef = useRef<HTMLElement | null>(null);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const [indicator, setIndicator] = useState<{
    x: number;
    w: number;
    visible: boolean;
  }>({ x: 0, w: 0, visible: false });

  const updateIndicator = useCallback((sectionId: string) => {
    const navEl = navRef.current;
    const linkEl = sectionId ? linkRefs.current[sectionId] : null;
    if (!navEl || !linkEl) {
      setIndicator((prev) =>
        prev.visible ? { ...prev, visible: false } : prev
      );
      return;
    }
    setIndicator({
      x: linkEl.offsetLeft + 10,
      w: Math.max(0, linkEl.offsetWidth - 20),
      visible: true,
    });
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => updateIndicator(activeSection), 0);
    return () => window.clearTimeout(id);
  }, [activeSection, updateIndicator]);

  useEffect(() => {
    const onResize = () => updateIndicator(activeSection);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [activeSection, updateIndicator]);

  useEffect(() => {
    let rafPending = false;
    let unsubOnce: (() => void) | null = null;

    const updateScrollState = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const progress = Math.min(1, Math.max(0, y / maxScroll));
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${progress.toFixed(4)})`;
      }
    };

    const scheduleScrollUpdate = () => {
      if (rafPending) return;
      rafPending = true;
      unsubOnce = subscribeRaf(() => {
        rafPending = false;
        unsubOnce?.();
        unsubOnce = null;
        updateScrollState();
      });
    };

    updateScrollState();
    window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    window.addEventListener('resize', scheduleScrollUpdate, { passive: true });

    const unsubSpy = subscribeShowcaseScrollSpy(({ activeId }) => {
      setActiveSection(mapSpySectionToNavId(activeId));
    });

    return () => {
      window.removeEventListener('scroll', scheduleScrollUpdate);
      window.removeEventListener('resize', scheduleScrollUpdate);
      unsubOnce?.();
      unsubSpy();
    };
  }, []);

  // Lock body scroll & support Escape when full-height mobile sheet is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  return (
    <header
      data-scrolled={scrolled ? 'true' : 'false'}
      className={cn(
        'showcase-header-surface sticky top-0 z-20 border-b',
        scrolled
          ? 'border-[var(--border-strong)]'
          : 'border-[var(--border-hairline)]'
      )}
    >
      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
        {/* Brand */}
        <Link
          href="/"
          className="group flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-[var(--radius-control)]"
        >
          <div className="flex size-7 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors group-hover:border-[var(--accent-primary)]">
            <LoomaMark className="size-4" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
            Looma
          </span>
          <span className="hidden rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px] tracking-wider uppercase text-[var(--text-muted)] sm:inline">
            Console
          </span>
        </Link>

        {/* Primary In-Page Navigation with Transform-Only Sliding Vermilion Underline (Desktop >= 1120px) */}
        <nav
          ref={navRef}
          aria-label="Primary navigation"
          className="relative hidden items-center gap-1 text-xs font-medium text-[var(--text-secondary)] min-[1120px]:flex"
        >
          {SECTION_ANCHORS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <a
                key={item.id}
                ref={(el) => {
                  linkRefs.current[item.id] = el;
                }}
                href={item.href}
                aria-current={isActive ? 'location' : undefined}
                className={cn(
                  'inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] px-2.5 transition-colors hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]',
                  isActive && 'text-[var(--text-primary)]'
                )}
              >
                {item.label}
              </a>
            );
          })}

          {/* Sliding Vermilion Underline — GPU transform only (translate3d + scaleX) */}
          <span
            aria-hidden="true"
            data-testid="nav-active-indicator"
            className="pointer-events-none absolute bottom-1.5 left-0 h-[1.5px] w-px origin-left bg-[var(--accent-primary)]"
            style={{
              opacity: indicator.visible ? 1 : 0,
              transform: `translate3d(${indicator.x}px, 0, 0) scaleX(${indicator.w})`,
              transition:
                'transform var(--dur-base) var(--ease-enter), opacity var(--dur-fast) var(--ease-enter)',
            }}
          />
        </nav>

        {/* Right Controls: Single Theme Toggle + Reserved Auth Slot + Open Console + Menu (<1120px) */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <SegmentedThemeControl />

          <div
            data-testid="header-auth-slot"
            className="hidden h-11 w-[72px] shrink-0 items-center justify-end min-[1120px]:flex"
          >
            <Suspense
              fallback={
                <Link
                  href="/sign-in"
                  className="inline-flex h-11 w-[72px] shrink-0 items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] text-xs font-medium text-[var(--text-secondary)]"
                >
                  Sign in
                </Link>
              }
            >
              <HeaderAuthSlot />
            </Suspense>
          </div>

          <Suspense fallback={null}>
            <Show when="signed-in">
              <div className="flex h-11 shrink-0 items-center justify-center min-[1120px]:hidden">
                <ShowcaseAccountMenu />
              </div>
            </Show>
          </Suspense>

          <Link
            href="/workspace"
            data-testid="header-open-console"
            className="loom-btn loom-btn-secondary inline-flex h-11 shrink-0 items-center gap-1 border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-xs font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] sm:px-3"
          >
            <span className="hidden sm:inline">Open Console</span>
            <span className="sm:hidden">Console</span>
            <ArrowUpRight className="loom-btn-arrow size-3.5 shrink-0" />
          </Link>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-expanded={mobileMenuOpen}
            aria-controls="showcase-mobile-nav"
            aria-label={
              mobileMenuOpen
                ? 'Close navigation menu'
                : 'Open navigation menu'
            }
            data-testid="showcase-mobile-menu-toggle"
            className="inline-flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] min-[1120px]:hidden"
          >
            {mobileMenuOpen ? (
              <X className="size-4" strokeWidth={1.75} />
            ) : (
              <Menu className="size-4" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

      {/* Razor-thin 1px Signal Vermilion scroll-progress hairline tucked along the bottom header border */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-px overflow-hidden"
      >
        <div
          ref={progressBarRef}
          data-testid="header-scroll-progress"
          className="h-full w-full origin-left bg-[var(--accent-primary)] will-change-transform"
          style={{ transform: 'scaleX(0)' }}
        />
      </div>

      {/* Full-Height Mobile Navigation Sheet (< 1120px) with Staggered Link Reveal */}
      {mobileMenuOpen && (
        <div
          id="showcase-mobile-nav"
          data-testid="showcase-mobile-nav"
          className="fixed inset-x-0 top-16 z-30 flex h-[calc(100dvh-4rem)] flex-col justify-between overflow-y-auto border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-5 py-6 min-[1120px]:hidden"
        >
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {SECTION_ANCHORS.map((item, idx) => {
              const isActive = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={isActive ? 'location' : undefined}
                  onClick={() => setMobileMenuOpen(false)}
                  style={{ ['--sheet-delay' as string]: `${idx * 40}ms` }}
                  className={cn(
                    'loom-sheet-item flex min-h-[48px] items-center justify-between rounded-[var(--radius-control)] border-b border-[var(--border-hairline)] px-2 text-base font-medium transition-colors hover:bg-[var(--bg-subtle)]',
                    isActive
                      ? 'text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)]'
                  )}
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {item.num}
                  </span>
                </a>
              );
            })}
          </nav>

          <div className="mt-8 space-y-3 border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center gap-3">
              <Link
                href="/studio"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] flex-1 items-center justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <span>Kling Studio</span>
                <ArrowUpRight className="size-3.5 text-[var(--text-muted)]" />
              </Link>
              <Link
                href="/settings"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] flex-1 items-center justify-between rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <span>Settings</span>
                <ArrowUpRight className="size-3.5 text-[var(--text-muted)]" />
              </Link>
            </div>

            <div className="flex items-center justify-between gap-3">
              <Suspense fallback={null}>
                <Show when="signed-out">
                  <SignInButton mode="modal">
                    <button
                      type="button"
                      onClick={() => setMobileMenuOpen(false)}
                      className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 text-xs font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]"
                    >
                      Sign in
                    </button>
                  </SignInButton>
                </Show>
                <Show when="signed-in">
                  <MobileMenuSignOutButton
                    onDone={() => setMobileMenuOpen(false)}
                  />
                </Show>
              </Suspense>

              <Link
                href="/workspace"
                onClick={() => setMobileMenuOpen(false)}
                className="loom-btn inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 bg-[var(--accent-fill-strong)] px-4 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-fill-strong-hover)]"
              >
                <span>Launch Live Workspace</span>
                <ArrowUpRight className="loom-btn-arrow size-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
