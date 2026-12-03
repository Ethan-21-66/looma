'use client';

import { type ReactNode, Suspense, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { AmbientBackground } from './AmbientBackground';
import { LeftRail } from './LeftRail';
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

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const hydrateFromServer = useWorkspaceStore((s) => s.hydrateFromServer);
  const isCanvasOpen = useWorkspaceStore((s) => s.isCanvasOpen);
  const isCommandPaletteOpen = useWorkspaceStore(
    (s) => s.isCommandPaletteOpen
  );
  const setCommandPaletteOpen = useWorkspaceStore(
    (s) => s.setCommandPaletteOpen
  );
  const isTourOpen = useWorkspaceStore((s) => s.isTourOpen);

  useEffect(() => {
    void hydrateFromServer();
  }, [hydrateFromServer]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useWorkspaceStore.getState().isCommandPaletteOpen);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setCommandPaletteOpen]);

  return (
    <div className="relative isolate flex h-screen w-full overflow-hidden bg-transparent text-foreground">
      <AmbientBackground />

      {/* Pane 1: Collapsible Left Rail */}
      <div className="relative z-10 flex h-full shrink-0">
        <Suspense
          fallback={
            <aside className="hidden h-full w-[256px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]/96 lg:block" />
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
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-transparent">
          {children}
        </main>
      </div>

      {/* Pane 3: Lazy Slide-over Living Canvas Drawer */}
      {isCanvasOpen && (
        <div className="relative z-10 flex h-full shrink-0">
          <DynamicLivingCanvas />
        </div>
      )}

      {/* Lazy Interactive Overlays */}
      {isCommandPaletteOpen && <DynamicCommandPalette />}
      {isTourOpen && <DynamicFeatureTour />}
    </div>
  );
}
