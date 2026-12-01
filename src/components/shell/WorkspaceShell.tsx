'use client';

import { type ReactNode, Suspense, useEffect } from 'react';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { AmbientBackground } from './AmbientBackground';
import { CommandPalette } from './CommandPalette';
import { FeatureTour } from './FeatureTour';
import { LeftRail } from './LeftRail';
import { LivingCanvas } from './LivingCanvas';
import { TopBar } from './TopBar';

export function WorkspaceShell({ children }: { children: ReactNode }) {
  const hydrateFromServer = useWorkspaceStore((s) => s.hydrateFromServer);

  useEffect(() => {
    void hydrateFromServer();
  }, [hydrateFromServer]);

  return (
    <div className="relative flex h-screen w-full overflow-hidden bg-transparent text-foreground">
      <AmbientBackground />

      {/* Pane 1: Collapsible Left Rail */}
      <Suspense
        fallback={
          <aside className="hidden h-full w-[260px] shrink-0 border-r border-sidebar-border bg-sidebar lg:block" />
        }
      >
        <LeftRail />
      </Suspense>

      {/* Pane 2: Adaptive Center Stage */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Suspense
          fallback={
            <header className="h-14 shrink-0 border-b border-border bg-card/85" />
          }
        >
          <TopBar />
        </Suspense>
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </main>
      </div>

      {/* Pane 3: Slide-over Living Canvas Drawer */}
      <LivingCanvas />

      {/* Global Interactive Overlays */}
      <CommandPalette />
      <FeatureTour />
    </div>
  );
}
