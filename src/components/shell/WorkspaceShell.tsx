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
    <div className="relative isolate flex h-screen w-full overflow-hidden bg-transparent text-foreground">
      <AmbientBackground />

      {/* Pane 1: Collapsible Left Rail */}
      <div className="relative z-10 flex h-full shrink-0">
        <Suspense
          fallback={
            <aside className="hidden h-full w-[256px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 backdrop-blur-md lg:block" />
          }
        >
          <LeftRail />
        </Suspense>
      </div>

      {/* Pane 2: Adaptive Center Stage */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden bg-transparent">
        <Suspense
          fallback={
            <header className="h-14 shrink-0 border-b border-border bg-card/75 backdrop-blur-xl" />
          }
        >
          <TopBar />
        </Suspense>
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-transparent">
          {children}
        </main>
      </div>

      {/* Pane 3: Slide-over Living Canvas Drawer */}
      <div className="relative z-10 flex h-full shrink-0">
        <LivingCanvas />
      </div>

      {/* Global Interactive Overlays */}
      <CommandPalette />
      <FeatureTour />
    </div>
  );
}
