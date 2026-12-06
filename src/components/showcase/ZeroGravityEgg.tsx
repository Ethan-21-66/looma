'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';

interface FloatingBody {
  el: HTMLElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  dragging: boolean;
  origCursor: string;
  origUserSelect: string;
  origZIndex: string;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], [contenteditable=""]'));
}

/**
 * OPTIONAL (cleanly removable): Footer "Release [G]" toggle button.
 * Dispatches looma:toggle-gravity so removing ZeroGravityEgg stays decoupled.
 */
export function ReleaseGravityFooterToggle() {
  const [active, setActive] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const syncReduced = () => setReduced(isStaticMotionPreferred());
    const initId = window.setTimeout(syncReduced, 0);

    const onState = (event: Event) => {
      const custom = event as CustomEvent<{ active?: boolean }>;
      setActive(Boolean(custom.detail?.active));
    };
    window.addEventListener('looma:gravity-state', onState);
    return () => {
      window.clearTimeout(initId);
      window.removeEventListener('looma:gravity-state', onState);
    };
  }, []);

  if (reduced) return null;

  return (
    <button
      type="button"
      data-testid="footer-release-toggle"
      aria-pressed={active}
      onClick={() => {
        window.dispatchEvent(new CustomEvent('looma:toggle-gravity'));
      }}
      className="inline-flex items-center gap-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text-primary)]"
    >
      <span>{active ? 'Reset [Esc]' : 'Release [G]'}</span>
    </button>
  );
}

/**
 * OPTIONAL (cleanly removable): Zero-Gravity easter egg triggered by pressing G
 * or clicking "Release [G]" in the footer. Detaches cards + weave threads with
 * lightweight gravity/buoyancy & pointer drag physics on the shared rAF loop.
 * Disabled under prefers-reduced-motion; never fires inside editable inputs.
 */
export function ZeroGravityEgg() {
  const [active, setActive] = useState(false);
  const bodiesRef = useRef<FloatingBody[]>([]);
  const dragRef = useRef<{
    body: FloatingBody;
    startPointerX: number;
    startPointerY: number;
    startBodyX: number;
    startBodyY: number;
    lastPointerX: number;
    lastPointerY: number;
  } | null>(null);

  const restoreAll = useCallback(() => {
    const bodies = bodiesRef.current;
    for (const b of bodies) {
      b.el.style.transition = 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)';
      b.el.style.transform = '';
      b.el.style.cursor = b.origCursor;
      b.el.style.userSelect = b.origUserSelect;
      b.el.style.zIndex = b.origZIndex;
      const elRef = b.el;
      window.setTimeout(() => {
        elRef.style.transition = '';
      }, 450);
    }
    bodiesRef.current = [];
    dragRef.current = null;
    document.documentElement.removeAttribute('data-zero-gravity');
    window.dispatchEvent(
      new CustomEvent('looma:weave-gravity', { detail: { active: false } })
    );
    window.dispatchEvent(
      new CustomEvent('looma:gravity-state', { detail: { active: false } })
    );
    setActive(false);
  }, []);

  const engage = useCallback(() => {
    if (isStaticMotionPreferred()) return;
    if (bodiesRef.current.length > 0) return;

    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('[data-rim-card="true"]')
    );
    const bodies: FloatingBody[] = cards.map((el, idx) => {
      const sign = idx % 2 === 0 ? 1 : -1;
      const body: FloatingBody = {
        el,
        x: 0,
        y: 0,
        vx: sign * (18 + (idx % 3) * 9),
        vy: -24 - (idx % 4) * 8,
        rot: 0,
        vrot: sign * (2.6 + (idx % 3) * 1.1),
        dragging: false,
        origCursor: el.style.cursor,
        origUserSelect: el.style.userSelect,
        origZIndex: el.style.zIndex,
      };
      el.style.transition = 'none';
      el.style.cursor = 'grab';
      el.style.userSelect = 'none';
      el.style.zIndex = '15';
      return body;
    });

    bodiesRef.current = bodies;
    document.documentElement.setAttribute('data-zero-gravity', 'true');
    window.dispatchEvent(
      new CustomEvent('looma:weave-gravity', { detail: { active: true } })
    );
    window.dispatchEvent(
      new CustomEvent('looma:gravity-state', { detail: { active: true } })
    );
    setActive(true);
  }, []);

  // Global G / Esc keyboard handler & footer toggle listener
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isStaticMotionPreferred()) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'Escape' && bodiesRef.current.length > 0) {
        event.preventDefault();
        restoreAll();
        return;
      }

      if (
        (event.key === 'g' || event.key === 'G') &&
        !isEditableElement(event.target)
      ) {
        event.preventDefault();
        if (bodiesRef.current.length > 0) {
          restoreAll();
        } else {
          engage();
        }
      }
    };

    const onToggle = () => {
      if (isStaticMotionPreferred()) return;
      if (bodiesRef.current.length > 0) {
        restoreAll();
      } else {
        engage();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('looma:toggle-gravity', onToggle);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('looma:toggle-gravity', onToggle);
      if (bodiesRef.current.length > 0) {
        restoreAll();
      }
    };
  }, [engage, restoreAll]);

  // Lightweight buoyancy + drag physics loop on our single shared subscribeRaf loop
  useEffect(() => {
    if (!active) return;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      const card = target?.closest<HTMLElement>('[data-rim-card="true"]');
      if (!card) return;
      const body = bodiesRef.current.find((b) => b.el === card);
      if (!body) return;
      body.dragging = true;
      body.el.style.cursor = 'grabbing';
      body.el.style.zIndex = '25';
      dragRef.current = {
        body,
        startPointerX: event.clientX,
        startPointerY: event.clientY,
        startBodyX: body.x,
        startBodyY: body.y,
        lastPointerX: event.clientX,
        lastPointerY: event.clientY,
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const dx = event.clientX - drag.startPointerX;
      const dy = event.clientY - drag.startPointerY;
      drag.body.x = drag.startBodyX + dx;
      drag.body.y = drag.startBodyY + dy;
      drag.body.vx = (event.clientX - drag.lastPointerX) * 14;
      drag.body.vy = (event.clientY - drag.lastPointerY) * 14;
      drag.lastPointerX = event.clientX;
      drag.lastPointerY = event.clientY;
    };

    const onPointerUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      drag.body.dragging = false;
      drag.body.el.style.cursor = 'grab';
      drag.body.el.style.zIndex = '15';
      dragRef.current = null;
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);

    const unsub = subscribeRaf((now, dtMs) => {
      const dt = Math.min(0.032, Math.max(0.004, dtMs / 1000));
      const t = now * 0.001;
      const maxX = Math.min(120, window.innerWidth * 0.08);
      const maxY = 58;

      for (let i = 0; i < bodiesRef.current.length; i++) {
        const b = bodiesRef.current[i];
        if (!b.dragging) {
          // Gentle zero-gravity buoyancy + soft spring bounds so cards drift cleanly
          b.vx += Math.sin(t * 0.9 + i * 1.7) * 14 * dt;
          b.vy += Math.cos(t * 0.75 + i * 2.1) * 12 * dt;
          b.vx *= 0.985;
          b.vy *= 0.985;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.rot += b.vrot * dt;
          b.vrot *= 0.992;

          if (b.x > maxX) {
            b.x = maxX;
            b.vx = -Math.abs(b.vx) * 0.72;
          } else if (b.x < -maxX) {
            b.x = -maxX;
            b.vx = Math.abs(b.vx) * 0.72;
          }
          if (b.y > maxY) {
            b.y = maxY;
            b.vy = -Math.abs(b.vy) * 0.72;
          } else if (b.y < -maxY) {
            b.y = -maxY;
            b.vy = Math.abs(b.vy) * 0.72;
          }
          if (b.rot > 4.2) {
            b.rot = 4.2;
            b.vrot = -Math.abs(b.vrot) * 0.7;
          } else if (b.rot < -4.2) {
            b.rot = -4.2;
            b.vrot = Math.abs(b.vrot) * 0.7;
          }
        }

        b.el.style.transform = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) rotate(${b.rot.toFixed(2)}deg)`;
      }
    });

    return () => {
      unsub();
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [active]);

  if (!active) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="zero-gravity-banner"
      className="fixed top-20 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[var(--accent-primary)] bg-[var(--bg-surface)] px-4 py-1.5 font-mono text-xs text-[var(--text-primary)] shadow-md"
    >
      <span>Zero-Gravity Active · Drag any card</span>
      <button
        type="button"
        onClick={restoreAll}
        data-testid="zero-gravity-reset"
        className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2 py-0.5 text-xs font-semibold text-[var(--accent-text)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <RotateCcw className="size-3" />
        <span>Reset [Esc]</span>
      </button>
    </div>
  );
}
