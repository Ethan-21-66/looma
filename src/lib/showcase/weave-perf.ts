export interface WatchdogEvent {
  atMs: number;
  reason: string;
  fromDpr: number;
  toDpr: number;
  fromDensity: number;
  toDensity: number;
}

export interface WeavePerfSnapshot {
  enabled: boolean;
  frameCount: number;
  fps: number;
  avgMs: number;
  p95Ms: number;
  maxGapMs: number;
  skippedFrames: number; // dt > 25ms (> 1.5 frames at 60Hz)
  frozenIntervals: number; // dt > 100ms
  dpr: number;
  density: number; // 1.0 full -> 0.5 reduced
  instanceCount: number;
  watchdogDowngrades: number;
  watchdogLog: WatchdogEvent[];
  activeState: string;
  scrollVelocity: number;
}

const SAMPLE_WINDOW = 240;

class WeavePerfStore {
  private samples = new Float32Array(SAMPLE_WINDOW);
  private sampleIndex = 0;
  private sampleFilled = 0;
  private frameCount = 0;
  private maxGapMs = 0;
  private skippedFrames = 0;
  private frozenIntervals = 0;
  private dpr = 1;
  private density = 1;
  private instanceCount = 0;
  private watchdogDowngrades = 0;
  private watchdogLog: WatchdogEvent[] = [];
  private activeState = 'hero';
  private scrollVelocity = 0;
  private listeners = new Set<() => void>();
  private lastNotifyMs = 0;

  isEnabled(): boolean {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get('perf') !== '1') return false;
    const host = window.location.hostname;
    const isLocal =
      host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    return process.env.NODE_ENV !== 'production' || isLocal;
  }

  reset() {
    this.samples.fill(0);
    this.sampleIndex = 0;
    this.sampleFilled = 0;
    this.frameCount = 0;
    this.maxGapMs = 0;
    this.skippedFrames = 0;
    this.frozenIntervals = 0;
    this.notify(true);
  }

  recordFrame(
    dtMs: number,
    meta: {
      dpr: number;
      density?: number;
      instanceCount: number;
      activeState?: string;
      scrollVelocity?: number;
    }
  ) {
    if (!this.isEnabled()) return;
    if (!(dtMs > 0 && dtMs < 5000)) return;

    this.samples[this.sampleIndex] = dtMs;
    this.sampleIndex = (this.sampleIndex + 1) % SAMPLE_WINDOW;
    if (this.sampleFilled < SAMPLE_WINDOW) this.sampleFilled += 1;

    this.frameCount += 1;
    if (dtMs > this.maxGapMs) this.maxGapMs = dtMs;
    if (dtMs > 25) this.skippedFrames += 1;
    if (dtMs > 100) this.frozenIntervals += 1;

    this.dpr = meta.dpr;
    if (meta.density !== undefined) this.density = meta.density;
    this.instanceCount = meta.instanceCount;
    if (meta.activeState !== undefined) this.activeState = meta.activeState;
    if (meta.scrollVelocity !== undefined) {
      this.scrollVelocity = meta.scrollVelocity;
    }

    this.notify(false);
  }

  recordWatchdog(event: WatchdogEvent) {
    if (!this.isEnabled()) return;
    this.watchdogDowngrades += 1;
    this.watchdogLog = [...this.watchdogLog.slice(-11), event];
    this.dpr = event.toDpr;
    this.density = event.toDensity;
    this.notify(true);
  }

  getSnapshot(): WeavePerfSnapshot {
    const enabled = this.isEnabled();
    const n = this.sampleFilled;
    if (n === 0) {
      return {
        enabled,
        frameCount: this.frameCount,
        fps: 0,
        avgMs: 0,
        p95Ms: 0,
        maxGapMs: Number(this.maxGapMs.toFixed(2)),
        skippedFrames: this.skippedFrames,
        frozenIntervals: this.frozenIntervals,
        dpr: this.dpr,
        density: this.density,
        instanceCount: this.instanceCount,
        watchdogDowngrades: this.watchdogDowngrades,
        watchdogLog: this.watchdogLog,
        activeState: this.activeState,
        scrollVelocity: Number(this.scrollVelocity.toFixed(3)),
      };
    }

    let sum = 0;
    const sorted = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = this.samples[i];
      sum += v;
      sorted[i] = v;
    }
    sorted.sort();
    const avgMs = sum / n;
    const p95Idx = Math.min(n - 1, Math.floor(n * 0.95));
    const p95Ms = sorted[p95Idx];
    const fps = avgMs > 0 ? 1000 / avgMs : 0;

    return {
      enabled,
      frameCount: this.frameCount,
      fps: Number(fps.toFixed(1)),
      avgMs: Number(avgMs.toFixed(2)),
      p95Ms: Number(p95Ms.toFixed(2)),
      maxGapMs: Number(this.maxGapMs.toFixed(2)),
      skippedFrames: this.skippedFrames,
      frozenIntervals: this.frozenIntervals,
      dpr: Number(this.dpr.toFixed(2)),
      density: Number(this.density.toFixed(2)),
      instanceCount: this.instanceCount,
      watchdogDowngrades: this.watchdogDowngrades,
      watchdogLog: this.watchdogLog,
      activeState: this.activeState,
      scrollVelocity: Number(this.scrollVelocity.toFixed(3)),
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(force: boolean) {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!force && now - this.lastNotifyMs < 180) return;
    this.lastNotifyMs = now;
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const weavePerf = new WeavePerfStore();

declare global {
  interface Window {
    __LOOMA_WEAVE_PERF__?: {
      snapshot: () => WeavePerfSnapshot;
      reset: () => void;
    };
  }
}

export function attachWeavePerfDebugHandle() {
  if (typeof window === 'undefined' || !weavePerf.isEnabled()) return;
  window.__LOOMA_WEAVE_PERF__ = {
    snapshot: () => weavePerf.getSnapshot(),
    reset: () => weavePerf.reset(),
  };
}
