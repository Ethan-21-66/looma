'use client';

import { type ReactNode, Suspense, useEffect } from 'react';
import dynamic from 'next/dynamic';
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
  const isTourOpen = useWorkspaceStore((s) => s.isTourOpen);

  useEffect(() => {
    void hydrateFromServer();
  }, [hydrateFromServer]);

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
    <div className="relative isolate flex h-screen w-full overflow-hidden bg-transparent text-foreground">
      <AmbientBackground />

      {/* Pane 1: Collapsible & Resizable Left Rail */}
      <div className="relative z-10 flex h-full shrink-0">
        <Suspense
          fallback={
            <aside className="hidden h-full w-[264px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]/96 lg:block" />
          }
        >
          <LeftRail />
        </Suspense>
      </div>

      {/* Pane 2: Adaptive Center Stage */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
        <Suspense
          fallback={
            <header className="h-14 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/96" />
          }
        >
          <TopBar />
        </Suspense>
        <ConnectivityBanner />
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-transparent">
          {children}
        </main>
        <Suspense fallback={null}>
          <MobileBottomNav />
        </Suspense>
      </div>

      {/* Pane 3: Lazy Slide-over Living Canvas Drawer */}
      {isCanvasOpen && (
        <div className="relative z-10 flex h-full shrink-0">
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
