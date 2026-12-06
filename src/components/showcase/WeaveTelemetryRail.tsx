'use client';

import { useEffect, useState } from 'react';
import { subscribeRaf } from '@/lib/showcase/raf-scheduler';
import { cn } from '@/lib/utils';

interface RailSectionSpec {
  index: string;
  id: string;
  name: string;
  state: string;
}

const RAIL_SECTIONS: readonly RailSectionSpec[] = [
  { index: '01', id: 'hero', name: 'HERO', state: 'DRIFT' },
  { index: '02', id: 'route', name: 'ROUTE', state: 'CONVERGE' },
  { index: '03', id: 'compare', name: 'COMPARE', state: 'PARALLEL' },
  { index: '04', id: 'canvas', name: 'CANVAS', state: 'PLANE' },
  { index: '05', id: 'studio', name: 'STUDIO', state: 'FILMSTRIP' },
  { index: '06', id: 'control', name: 'CONTROL', state: 'LATTICE' },
  { index: '07', id: 'live-console-preview', name: 'PREVIEW', state: 'LIVE' },
] as const;

/**
 * Fixed right-edge Weave Telemetry Rail (>= 1280px ONLY, hidden below xl).
 * Shows 01-07 hairline ticks, a vertical scroll progress bar, clickable jump targets,
 * and a crisp 10px monospace readout (e.g. "03 · COMPARE · PARALLEL").
 */
export function WeaveTelemetryRail() {
  const [activeIdx, setActiveIdx] = useState(0);
  const [scrollPct, setScrollPct] = useState(0);

  useEffect(() => {
    let lastScrollY = -1;
    let lastDocHeight = -1;

    const update = () => {
      const y = window.scrollY;
      const docHeight = document.documentElement.scrollHeight;
      if (y === lastScrollY && docHeight === lastDocHeight) return;
      lastScrollY = y;
      lastDocHeight = docHeight;

      const maxScroll = Math.max(1, docHeight - window.innerHeight);
      const pct = Math.min(1, Math.max(0, y / maxScroll));
      setScrollPct(pct);

      const probeY = window.innerHeight * 0.36;
      let current = 0;
      if (y > 4) {
        for (let i = 0; i < RAIL_SECTIONS.length; i++) {
          const el = document.getElementById(RAIL_SECTIONS[i].id);
          if (!el) continue;
          const rect = el.getBoundingClientRect();
          if (rect.height > 0 && rect.top <= probeY) {
            current = i;
          }
        }
      }
      setActiveIdx(current);
    };

    update();
    const unsub = subscribeRaf(update);
    window.addEventListener('resize', update, { passive: true });
    return () => {
      unsub();
      window.removeEventListener('resize', update);
    };
  }, []);

  const active = RAIL_SECTIONS[activeIdx] ?? RAIL_SECTIONS[0];
  const readout = `${active.index} · ${active.name} · ${active.state}`;

  return (
    <nav
      aria-label="Weave telemetry section rail"
      data-testid="weave-telemetry-rail"
      className="fixed top-1/2 right-3.5 z-20 hidden -translate-y-1/2 flex-col items-center gap-3 xl:flex"
    >
      {/* Vertical Ruler + 01-07 Clickable Hairline Ticks + Scroll Progress Bar */}
      <div className="relative flex flex-col items-end gap-1 py-1">
        {/* Background hairline track */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-[3px] bottom-2 w-px bg-[var(--border-hairline)]"
        >
          <div
            data-testid="weave-telemetry-progress"
            className="h-full w-full origin-top bg-[var(--accent-primary)]"
            style={{ transform: `scaleY(${Math.max(0.02, scrollPct)})` }}
          />
        </div>

        {RAIL_SECTIONS.map((sec, idx) => {
          const isCurrent = idx === activeIdx;
          return (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              aria-label={`Jump to ${sec.index} ${sec.name} — ${sec.state}`}
              aria-current={isCurrent ? 'location' : undefined}
              data-testid={`rail-tick-${sec.index}`}
              className="group relative flex h-6 items-center gap-1.5 rounded-sm pr-0.5 pl-1 transition-colors"
            >
              <span
                className={cn(
                  'font-mono text-[10px] tabular-nums transition-colors',
                  isCurrent
                    ? 'font-semibold text-[var(--accent-text)]'
                    : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
                )}
              >
                {sec.index}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'block h-px transition-[width,background-color] duration-200',
                  isCurrent
                    ? 'w-3.5 bg-[var(--accent-primary)]'
                    : 'w-2 bg-[var(--border-strong)] group-hover:w-3 group-hover:bg-[var(--text-primary)]'
                )}
              />
            </a>
          );
        })}
      </div>

      {/* 10px Monospace Vertical Readout */}
      <div
        data-testid="weave-telemetry-readout"
        className="select-none rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90 px-1 py-2 font-mono text-[10px] tracking-[0.14em] uppercase tabular-nums text-[var(--text-secondary)]"
        style={{ writingMode: 'vertical-rl' }}
      >
        {readout}
      </div>
    </nav>
  );
}
