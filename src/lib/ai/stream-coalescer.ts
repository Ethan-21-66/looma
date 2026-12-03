export interface StreamCoalescer {
  push: (key: string, chunk: string) => void;
  flush: () => void;
  cancel: () => void;
}

/**
 * Coalesces high-frequency SSE token chunks into ~30fps (33ms) batches aligned
 * with requestAnimationFrame so Zustand never re-renders the tree per raw byte.
 */
export function createStreamCoalescer(
  onFlush: (batchedByKey: Record<string, string>) => void,
  options?: { minIntervalMs?: number }
): StreamCoalescer {
  const minIntervalMs = options?.minIntervalMs ?? 33;
  let buffer: Record<string, string> = {};
  let hasPending = false;
  let scheduledHandle: number | ReturnType<typeof setTimeout> | null = null;
  let scheduledViaRaf = false;
  let lastFlushMs = -minIntervalMs;

  const nowMs = () =>
    typeof performance !== 'undefined' ? performance.now() : Date.now();

  const clearScheduled = () => {
    if (scheduledHandle === null) return;
    if (scheduledViaRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(scheduledHandle as number);
    } else {
      clearTimeout(scheduledHandle as ReturnType<typeof setTimeout>);
    }
    scheduledHandle = null;
  };

  const flush = () => {
    clearScheduled();
    if (!hasPending) return;
    const payload = buffer;
    buffer = {};
    hasPending = false;
    lastFlushMs = nowMs();
    onFlush(payload);
  };

  const schedule = () => {
    if (scheduledHandle !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      scheduledViaRaf = true;
      scheduledHandle = requestAnimationFrame(() => {
        scheduledHandle = null;
        if (nowMs() - lastFlushMs >= minIntervalMs) {
          flush();
        } else {
          schedule();
        }
      });
      return;
    }

    const elapsed = nowMs() - lastFlushMs;
    const delay = Math.max(0, minIntervalMs - elapsed);
    scheduledViaRaf = false;
    scheduledHandle = setTimeout(() => {
      scheduledHandle = null;
      flush();
    }, delay);
  };

  const push = (key: string, chunk: string) => {
    if (!chunk) return;
    buffer[key] = (buffer[key] ?? '') + chunk;
    hasPending = true;
    schedule();
  };

  const cancel = () => {
    clearScheduled();
    buffer = {};
    hasPending = false;
  };

  return { push, flush, cancel };
}
