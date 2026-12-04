'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Film, ImageIcon, KeyRound, Layers, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const STUDIO_MODES: Array<{
  id: 't2i' | 'i2v' | 'i2i';
  label: string;
  icon: typeof ImageIcon;
}> = [
  { id: 't2i', label: 'Text to Image', icon: ImageIcon },
  { id: 'i2v', label: 'Image to Video', icon: Film },
  { id: 'i2i', label: 'Image to Image', icon: Layers },
];

export function StudioHeader() {
  const studioMode = useWorkspaceStore((s) => s.studioMode);
  const setStudioMode = useWorkspaceStore((s) => s.setStudioMode);
  const connectedProviders = useWorkspaceStore((s) => s.connectedProviders);
  const demoPreviewMode = useWorkspaceStore((s) => s.demoPreviewMode);
  const setDemoPreviewMode = useWorkspaceStore((s) => s.setDemoPreviewMode);

  const hasKlingKey = connectedProviders.includes('kling');

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <Image
            src="/icons/kling.svg"
            alt="Kling AI"
            width={34}
            height={34}
            className="rounded-lg"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold">Kling AI Media Studio</h1>
              <Badge variant="secondary" className="gap-1 text-xs">
                <Sparkles className="size-3 text-primary" />
                Async Queue Engine
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground sm:text-sm">
              Generate visual media asynchronously, inspect metadata &amp; cost,
              and send assets directly to Chat or Living Canvas.
            </p>
          </div>
        </div>

        <nav
          aria-label="Studio pipeline mode"
          className="flex flex-wrap items-center gap-1 rounded-xl border border-border bg-muted/50 p-1"
        >
          {STUDIO_MODES.map((m) => {
            const Icon = m.icon;
            const active = studioMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => setStudioMode(m.id)}
                className={cn(
                  'inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="size-3.5 text-[var(--accent-primary)]" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {!hasKlingKey && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-4 py-2.5 text-xs"
        >
          <span className="text-[var(--text-primary)]">
            {demoPreviewMode
              ? 'Demo Preview Mode active — sample renders will be generated locally without Kling billing.'
              : 'No Kling AI key configured yet. Add your Kling BYOK key or enable Demo Preview Mode to explore Studio.'}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="xs"
              variant={demoPreviewMode ? 'default' : 'outline'}
              onClick={() => setDemoPreviewMode(!demoPreviewMode)}
              className="h-7 text-[11px]"
            >
              {demoPreviewMode ? 'Demo Preview: On' : 'Enable Demo Preview Mode'}
            </Button>
            <Button
              nativeButton={false}
              size="xs"
              variant="outline"
              render={<Link href="/settings?tab=keys" />}
              className="h-7 gap-1 text-[11px]"
            >
              <KeyRound className="size-3" />
              Add Kling Key
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
