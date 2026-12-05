import { describe, expect, it, vi } from 'vitest';
import {
  getActiveRafSubscribersCount,
  subscribeRaf,
} from '../raf-scheduler';

describe('shared showcase rAF scheduler', () => {
  it('shares a single requestAnimationFrame loop across multiple subscribers and stops when empty', () => {
    let queued: FrameRequestCallback | null = null;
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        queued = cb;
        return 101;
      });
    const cancelSpy = vi
      .spyOn(window, 'cancelAnimationFrame')
      .mockImplementation(() => {});

    const fnA = vi.fn();
    const fnB = vi.fn();

    const unsubA = subscribeRaf(fnA);
    const unsubB = subscribeRaf(fnB);

    expect(getActiveRafSubscribersCount()).toBe(2);
    expect(rafSpy).toHaveBeenCalledTimes(1);

    // Run one shared frame -> both callbacks receive the frame
    const frameCb = queued as FrameRequestCallback | null;
    frameCb?.(16.6);
    expect(fnA).toHaveBeenCalledTimes(1);
    expect(fnB).toHaveBeenCalledTimes(1);

    unsubA();
    expect(getActiveRafSubscribersCount()).toBe(1);
    expect(cancelSpy).not.toHaveBeenCalled();

    unsubB();
    expect(getActiveRafSubscribersCount()).toBe(0);
    expect(cancelSpy).toHaveBeenCalled();

    rafSpy.mockRestore();
    cancelSpy.mockRestore();
  });
});
