import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStreamCoalescer } from '../stream-coalescer';

describe('createStreamCoalescer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(Date.now()), 16)
    );
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('coalesces rapid chunks within the frame window into a single batched flush', () => {
    const flushes: Array<Record<string, string>> = [];
    const coalescer = createStreamCoalescer(
      (batched) => flushes.push(batched),
      { minIntervalMs: 33 }
    );

    coalescer.push('msg-1', 'Hello');
    coalescer.push('msg-1', ' ');
    coalescer.push('msg-1', 'Looma');
    coalescer.push('msg-2', 'Parallel');

    expect(flushes).toHaveLength(0);

    vi.advanceTimersByTime(40);
    expect(flushes).toHaveLength(1);
    expect(flushes[0]).toEqual({
      'msg-1': 'Hello Looma',
      'msg-2': 'Parallel',
    });
  });

  it('flushes synchronously on demand and discards pending chunks on cancel', () => {
    const flushes: Array<Record<string, string>> = [];
    const coalescer = createStreamCoalescer((batched) => flushes.push(batched));

    coalescer.push('msg-1', 'Immediate');
    coalescer.flush();
    expect(flushes).toEqual([{ 'msg-1': 'Immediate' }]);

    coalescer.push('msg-1', 'ShouldNotFlush');
    coalescer.cancel();
    vi.advanceTimersByTime(100);
    expect(flushes).toHaveLength(1);
  });
});
