export type RafCallback = (now: number, dt: number) => void;

const subscribers = new Set<RafCallback>();
let rafId = 0;
let lastNow = 0;
let visibilityBound = false;

function handleVisibilityChange() {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    stopLoop();
  } else if (subscribers.size > 0) {
    startLoop();
  }
}

function bindVisibilityOnce() {
  if (visibilityBound || typeof document === 'undefined') return;
  visibilityBound = true;
  document.addEventListener('visibilitychange', handleVisibilityChange);
}

function tick(now: number) {
  if (
    subscribers.size === 0 ||
    (typeof document !== 'undefined' && document.hidden)
  ) {
    rafId = 0;
    return;
  }

  const dt = lastNow === 0 ? 16.67 : Math.min(120, Math.max(0, now - lastNow));
  lastNow = now;

  // Snapshot iteration so callbacks may safely unsubscribe themselves mid-frame
  const snapshot = Array.from(subscribers);
  for (const cb of snapshot) {
    if (subscribers.has(cb)) {
      cb(now, dt);
    }
  }

  if (
    subscribers.size > 0 &&
    (typeof document === 'undefined' || !document.hidden)
  ) {
    rafId = window.requestAnimationFrame(tick);
  } else {
    rafId = 0;
  }
}

function startLoop() {
  if (
    rafId !== 0 ||
    typeof window === 'undefined' ||
    typeof window.requestAnimationFrame !== 'function' ||
    (typeof document !== 'undefined' && document.hidden)
  ) {
    return;
  }
  lastNow = 0;
  rafId = window.requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== 0 && typeof window !== 'undefined') {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

/**
 * Subscribe to Looma's single shared requestAnimationFrame loop.
 * Automatically starts when the first subscriber joins and cancels when empty or hidden.
 */
export function subscribeRaf(cb: RafCallback): () => void {
  bindVisibilityOnce();
  subscribers.add(cb);
  startLoop();

  return () => {
    subscribers.delete(cb);
    if (subscribers.size === 0) {
      stopLoop();
    }
  };
}

export function getActiveRafSubscribersCount(): number {
  return subscribers.size;
}

export function isStaticMotionPreferred(): boolean {
  if (typeof window === 'undefined') return true;
  const reduced =
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
    document.documentElement.dataset.reducedMotion === 'true';
  const saveData =
    typeof navigator !== 'undefined' &&
    Boolean(
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData
    );
  return reduced || saveData;
}

export function isFinePointerDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
}
