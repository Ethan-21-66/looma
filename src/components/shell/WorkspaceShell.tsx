'use client';

import { type ReactNode, Suspense, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { AmbientBackground } from './AmbientBackground';
import { ConnectivityBanner } from './ConnectivityBanner';
import { LeftRail } from './LeftRail';
import { MobileBottomNav } from './MobileBottomNav';
import { TopBar } from './TopBar';

const DynamicLivingCanvas = dynamic(
  () => import('./LivingCanvas').then((m) => m.LivingCanvas),
  { ssr: false }
);

const DynamicCommandPalette = dynamic(
  () => import('./CommandPalette').then((m) => m.CommandPalette),
  { ssr: false }
);

const DynamicFeatureTour = dynamic(
  () => import('./FeatureTour').then((m) => m.FeatureTour),
  { ssr: false }
);

const DynamicKeyboardShortcutsModal = dynamic(
  () =>
    import('./KeyboardShortcutsModal').then((m) => m.KeyboardShortcutsModal),
  { ssr: false }
);

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? '';
  const isChatRoute =
    pathname === '/workspace' || pathname.startsWith('/c/');
  const hydrateFromServer = useWorkspaceStore((s) => s.hydrateFromServer);
  const isCanvasOpen = useWorkspaceStore((s) => s.isCanvasOpen);
  const isCommandPaletteOpen = useWorkspaceStore(
    (s) => s.isCommandPaletteOpen
  );
  const setCommandPaletteOpen = useWorkspaceStore(
    (s) => s.setCommandPaletteOpen
  );
  const isShortcutsModalOpen = useWorkspaceStore(
    (s) => s.isShortcutsModalOpen
  );
  const setShortcutsModalOpen = useWorkspaceStore(
    (s) => s.setShortcutsModalOpen
  );
  const openOrCreateArtifact = useWorkspaceStore(
    (s) => s.openOrCreateArtifact
  );
  const reducedMotionOverride = useWorkspaceStore(
    (s) => s.reducedMotionOverride
  );
  const isTourOpen = useWorkspaceStore((s) => s.isTourOpen);

  useEffect(() => {
    void hydrateFromServer();
  }, [hydrateFromServer]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (reducedMotionOverride) {
      document.documentElement.dataset.reducedMotion = 'true';
    } else {
      delete document.documentElement.dataset.reducedMotion;
    }
  }, [reducedMotionOverride]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const raw = new URLSearchParams(window.location.search).get('sharedArtifact');
    if (!raw) return;

    let cancelled = false;
    const loadSharedArtifact = async () => {
      try {
        const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
        const pad = '='.repeat((4 - (normalized.length % 4)) % 4);
        const bin = atob(normalized + pad);
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
          title?: string;
          artifactType?: 'html' | 'code' | 'markdown' | 'diagram';
          language?: string | null;
          content?: string;
        };
        if (!cancelled && parsed.content) {
          openOrCreateArtifact({
            title: parsed.title || 'Shared Artifact',
            artifactType: parsed.artifactType ?? 'html',
            language: parsed.language ?? 'html',
            content: parsed.content,
            promptNote: 'Loaded from share link',
          });
          return;
        }
      } catch {
        // Not a base64 JSON payload — resolve as server-backed share token
      }

      if (typeof fetch !== 'function') return;
      try {
        const res = await fetch(
          `/api/artifacts?shareToken=${encodeURIComponent(raw)}`
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          artifact?: {
            title?: string;
            artifactType?: 'html' | 'code' | 'markdown' | 'diagram';
            language?: string | null;
            content?: string | null;
          };
        };
        if (!cancelled && data.artifact?.content) {
          openOrCreateArtifact({
            title: data.artifact.title || 'Shared Artifact',
            artifactType: data.artifact.artifactType ?? 'html',
            language: data.artifact.language ?? 'html',
            content: data.artifact.content,
            promptNote: 'Loaded from shared artifact link',
          });
        }
      } catch {
        // Ignore unavailable server share token
      }
    };

    void loadSharedArtifact();
    return () => {
      cancelled = true;
    };
  }, [openOrCreateArtifact]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(
          !useWorkspaceStore.getState().isCommandPaletteOpen
        );
        return;
      }

      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setShortcutsModalOpen(
          !useWorkspaceStore.getState().isShortcutsModalOpen
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setCommandPaletteOpen, setShortcutsModalOpen]);

  return (
    <div className="relative isolate flex h-[100dvh] w-full overflow-hidden bg-transparent text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:rounded-md focus:bg-[var(--bg-surface)] focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--text-primary)] focus:ring-2 focus:ring-[var(--accent-primary)]"
      >
        Skip to main content
      </a>
      <AmbientBackground />

      {/* Pane 1: Collapsible & Resizable Left Rail */}
      <div className="relative flex h-full min-h-0 shrink-0">
        <Suspense
          fallback={
            <aside className="hidden h-full w-[264px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] lg:block" />
          }
        >
          <LeftRail />
        </Suspense>
      </div>

      {/* Pane 2: Adaptive Center Stage */}
      <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
        <Suspense
          fallback={
            <header className="sticky top-0 z-20 h-14 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]" />
          }
        >
          <TopBar />
        </Suspense>
        <ConnectivityBanner />
        <main
          id="main-content"
          tabIndex={-1}
          style={isChatRoute ? undefined : { scrollbarGutter: 'stable' }}
          className={cn(
            'flex min-h-0 flex-1 flex-col bg-transparent focus:outline-none',
            isChatRoute
              ? 'overflow-hidden'
              : 'overflow-y-auto overscroll-y-contain'
          )}
        >
          {children}
        </main>
        <Suspense fallback={null}>
          <MobileBottomNav />
        </Suspense>
      </div>

      {/* Pane 3: Lazy Slide-over Living Canvas Drawer */}
      {isCanvasOpen && (
        <div className="relative flex h-full min-h-0 shrink-0">
          <DynamicLivingCanvas />
        </div>
      )}

      {/* Lazy Interactive Overlays */}
      {isCommandPaletteOpen && <DynamicCommandPalette />}
      {isShortcutsModalOpen && <DynamicKeyboardShortcutsModal />}
      {isTourOpen && <DynamicFeatureTour />}
    </div>
  );
}
