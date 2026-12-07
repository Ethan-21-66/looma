'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Film, ImageIcon, KeyRound, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';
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
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex items-start gap-3">
          <Image
            src="/icons/kling.svg"
            alt="Kling AI"
            width={34}
            height={34}
            className="mt-0.5 rounded-lg border border-[var(--border-hairline)]"
          />
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] tabular-nums text-[var(--text-muted)]">
              STUDIO · KLING ENGINE
            </p>
            <h1 className="mt-1 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              Kling AI Media Studio
            </h1>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-secondary)] sm:text-sm">
              Queue image and video renders asynchronously and send outputs
              directly to Chat or Living Canvas.
            </p>
          </div>
        </div>

        <nav
          aria-label="Studio pipeline mode"
          className="flex flex-wrap items-center gap-1 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1"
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
                  'inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors sm:min-h-[34px]',
                  active
                    ? 'border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'border border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <Icon
                  className={cn(
                    'size-3.5',
                    active
                      ? 'text-[var(--accent-primary)]'
                      : 'text-[var(--text-muted)]'
                  )}
                />
                <span>{m.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {!hasKlingKey && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-3 text-xs"
        >
          <span className="text-[var(--text-secondary)]">
            {demoPreviewMode
              ? 'Demo Preview Mode active — sample renders run locally without Kling billing.'
              : 'No Kling AI key configured yet. Add your BYOK key or enable Demo Preview Mode.'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={demoPreviewMode ? 'default' : 'outline'}
              onClick={() => setDemoPreviewMode(!demoPreviewMode)}
              className="min-h-[44px] text-xs sm:min-h-[32px]"
            >
              {demoPreviewMode ? 'Demo Preview: On' : 'Enable Demo Preview'}
            </Button>
            <Button
              nativeButton={false}
              size="sm"
              variant="outline"
              render={<Link href="/settings?tab=keys" />}
              className="min-h-[44px] gap-1.5 text-xs sm:min-h-[32px]"
            >
              <KeyRound className="size-3.5" />
              Add Kling Key
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
