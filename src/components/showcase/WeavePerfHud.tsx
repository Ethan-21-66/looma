'use client';

import { useEffect, useState } from 'react';
import {
  attachWeavePerfDebugHandle,
  weavePerf,
  type WeavePerfSnapshot,
} from '@/lib/showcase/weave-perf';

/**
 * Dev/local-only Weave FPS & Frame-Time HUD.
 * Toggled exclusively via `?perf=1` on dev/localhost. Renders null otherwise.
 */
export function WeavePerfHud() {
  const [snap, setSnap] = useState<WeavePerfSnapshot | null>(null);

  useEffect(() => {
    if (!weavePerf.isEnabled()) return;
    attachWeavePerfDebugHandle();
    const initId = window.setTimeout(() => {
      setSnap(weavePerf.getSnapshot());
    }, 0);
    const unsub = weavePerf.subscribe(() => {
      setSnap(weavePerf.getSnapshot());
    });
    return () => {
      window.clearTimeout(initId);
      unsub();
    };
  }, []);

  if (!snap || !snap.enabled) return null;

  return (
    <aside
      aria-label="Weave performance HUD"
      data-testid="weave-perf-hud"
      className="fixed bottom-3 left-3 z-[70] w-[264px] rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-2.5 font-mono text-[11px] leading-[1.45] tabular-nums text-[var(--text-primary)] shadow-md"
    >
      <div className="mb-1.5 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1">
        <span className="font-semibold tracking-wider uppercase text-[var(--accent-text)]">
          WEAVE PERF HUD
        </span>
        <button
          type="button"
          onClick={() => weavePerf.reset()}
          className="rounded border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          Reset
        </button>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[var(--text-secondary)]">
        <dt>FPS</dt>
        <dd className="text-right font-semibold text-[var(--text-primary)]">
          {snap.fps.toFixed(1)}
        </dd>
        <dt>Avg / p95</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.avgMs.toFixed(1)} / {snap.p95Ms.toFixed(1)} ms
        </dd>
        <dt>Max gap</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.maxGapMs.toFixed(1)} ms
        </dd>
        <dt>Skipped (&gt;25ms)</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.skippedFrames} (frz: {snap.frozenIntervals})
        </dd>
        <dt>DPR / Density</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.dpr.toFixed(2)}× / {Math.round(snap.density * 100)}%
        </dd>
        <dt>Instances</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.instanceCount}
        </dd>
        <dt>State / Vel</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.activeState} · {snap.scrollVelocity.toFixed(2)}
        </dd>
        <dt>Watchdog</dt>
        <dd className="text-right text-[var(--text-primary)]">
          {snap.watchdogDowngrades} downgrades
        </dd>
      </dl>

      {snap.watchdogLog.length > 0 && (
        <div className="mt-1.5 border-t border-[var(--border-hairline)] pt-1 text-[10px] text-[var(--text-muted)]">
          {snap.watchdogLog.slice(-3).map((ev, i) => (
            <div key={`${ev.atMs}-${i}`} className="truncate">
              {ev.reason}: DPR {ev.fromDpr}→{ev.toDpr}, D{' '}
              {Math.round(ev.fromDensity * 100)}→{Math.round(ev.toDensity * 100)}%
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
