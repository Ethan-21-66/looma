'use client';

import { useEffect, useState } from 'react';
import { Activity, CheckCircle2, RefreshCw } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PromptPresetsManager } from '@/components/settings/PromptPresetsManager';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

interface HealthResponse {
  ok: boolean;
  status: string;
  database: string;
  mode: string;
  message: string;
  timestamp: string;
}

export interface GeneralTabProps {
  hasSavedKeys: boolean;
}

export function GeneralTab({ hasSavedKeys }: GeneralTabProps) {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [checking, setChecking] = useState(false);

  const { demoPreviewMode, setDemoPreviewMode, connectedProviders } =
    useWorkspaceStore(
      useShallow((s) => ({
        demoPreviewMode: s.demoPreviewMode,
        setDemoPreviewMode: s.setDemoPreviewMode,
        connectedProviders: s.connectedProviders,
      }))
    );

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => res.json() as Promise<HealthResponse>)
      .then((data) => {
        if (active) setHealth(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const checkHealth = async () => {
    setChecking(true);
    try {
      const res = await fetch('/api/health');
      setHealth((await res.json()) as HealthResponse);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Activity className="size-4 text-[var(--accent-primary)]" />
            <div>
              <h2 className="text-sm font-semibold">
                System &amp; Database Health
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Live verification from <code>/api/health</code>
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={checkHealth}
            disabled={checking}
            className="gap-1.5 border-[var(--border-hairline)] text-xs"
          >
            <RefreshCw className={`size-3.5 ${checking ? 'animate-spin' : ''}`} />
            Re-check
          </Button>
        </div>

        {health && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-3 text-xs">
            <CheckCircle2
              className="size-4"
              style={{ color: 'var(--status-live)' }}
            />
            <span className="font-medium capitalize">{health.status}</span>
            <Badge variant="secondary" className="font-mono text-[10px]">
              db: {health.database}
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px]">
              mode: {health.mode}
            </Badge>
            <span className="text-[var(--text-secondary)]">
              {health.message}
            </span>
          </div>
        )}

        {connectedProviders.length === 0 && !hasSavedKeys && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-3.5 text-xs">
            <div className="max-w-lg space-y-0.5">
              <div className="font-semibold text-[var(--text-primary)]">
                Demo Preview Mode (Optional · Zero API Keys Configured)
              </div>
              <p className="text-[var(--text-secondary)]">
                Explore streaming chat, Compare Arena, Living Canvas, and Kling
                Studio with clearly labeled local sample responses until you add
                a BYOK key.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={demoPreviewMode}
              aria-label="Toggle demo preview mode"
              onClick={() => setDemoPreviewMode(!demoPreviewMode)}
              className={cn(
                'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors',
                demoPreviewMode
                  ? 'border-[var(--accent-fill-strong)] bg-[var(--accent-fill-strong)]'
                  : 'border-[rgba(38,34,30,0.28)] bg-[rgba(38,34,30,0.08)] dark:border-[rgba(232,228,218,0.28)] dark:bg-[rgba(232,228,218,0.12)]'
              )}
            >
              <span
                className={cn(
                  'inline-block size-4 rounded-full transition-transform',
                  demoPreviewMode
                    ? 'translate-x-[25px] bg-[var(--accent-ink)]'
                    : 'translate-x-[4px] bg-[#141312] dark:bg-[#F3F2EE]'
                )}
              />
            </button>
          </div>
        )}
      </section>

      <section
        id="presets"
        className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/92 p-5"
      >
        <div className="mb-3">
          <h2 className="text-sm font-semibold">
            Prompt Presets &amp; Slash Templates
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Create reusable prompts with custom slash commands and interactive{' '}
            <code>{'{{variable}}'}</code> placeholders.
          </p>
        </div>
        <PromptPresetsManager />
      </section>
    </div>
  );
}
