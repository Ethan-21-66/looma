'use client';

import { type ReactNode, Suspense } from 'react';
import { LeftRail } from './LeftRail';
import { LivingCanvas } from './LivingCanvas';
import { TopBar } from './TopBar';

export function WorkspaceShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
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
    </div>
  );
}
