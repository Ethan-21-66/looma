'use client';

import { useEffect, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import type { HeroProviderId } from '@/components/showcase/HeroLoomHead';
import {
  isFinePointerDevice,
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import {
  attachWeavePerfDebugHandle,
  weavePerf,
} from '@/lib/showcase/weave-perf';

const ANCHOR_NAMES = ['route', 'compare', 'canvas', 'studio', 'control'] as const;
const ANCHOR_COUNT = ANCHOR_NAMES.length;
const PROVIDER_IDS: readonly HeroProviderId[] = [
  'gemini',
  'groq',
  'cohere',
  'openrouter',
  'kling',
] as const;
const PROVIDER_COUNT = PROVIDER_IDS.length;
const READABLE_MAX = 12;

const DESKTOP_THREADS = 38; // 32–44 continuous silk threads (includes 5 provider-anchored harness threads)
const MOBILE_THREADS = 26;
const FULL_POINTS = 160; // ~140–200 spline points per thread
const MIN_POINTS = 96;
const MIN_THREAD_SCALE = 0.65;
const POINTER_RADIUS_PX = 180;
const POINTER_MAX_BOW_PX = 15; // ~14–16px smooth Gaussian bow
const RIGHT_RAIL_CLEARANCE_PX = 36; // Keep rightmost 36px spotless behind Telemetry Rail (>=1280px)
const RECT_MEASURE_THROTTLE_MS = 48;
const WATCHDOG_BOOT_GRACE_MS = 1600;
const WATCHDOG_FRAME_BUDGET_MS = 20;
const WATCHDOG_WORK_BUDGET_MS = 11;

interface ThreadConfig {
  index: number;
  xNorm: number; // [0.024 .. 0.96]
  layer: number; // 0 far, 0.5 mid, 1 near
  phase: number;
  speedMul: number;
  isAccent: boolean;
  isLockedEdge: boolean;
  providerIdx: number; // 0..4 for the 5 provider-anchored harness threads, -1 otherwise
  priority: number; // lower = kept first if density trims
}

interface ClickRipple {
  x: number;
  y: number;
  startTimeSec: number;
  strength: number;
}

interface ProviderPulse {
  providerIdx: number;
  startTimeSec: number;
  durationSec: number;
}

interface ReadableEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function buildThreadConfigs(isMobile: boolean): ThreadConfig[] {
  const count = isMobile ? MOBILE_THREADS : DESKTOP_THREADS;
  const threads: ThreadConfig[] = [];

  // 4 luminous Signal Vermilion accent threads in outer/mid-outer margins on desktop (2 on mobile)
  const accentIndices = isMobile
    ? new Set([1, count - 2])
    : new Set([1, 4, count - 5, count - 2]);

  // 5 harness thread indices mapped cleanly to GEMINI, GROQ, COHERE, OPENROUTER, KLING
  const providerSlotIndices = isMobile
    ? [3, 8, 13, 18, 22]
    : [6, 12, 19, 25, 31];
  const providerMap = new Map<number, number>();
  providerSlotIndices.forEach((slot, pIdx) => providerMap.set(slot, pIdx));

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const microShift = Math.sin(i * 2.37) * 0.0042;
    const xNorm = clamp(0.024 + t * 0.94 + microShift, 0.02, 0.968);
    const layer = i % 3 === 0 ? 1.0 : i % 3 === 1 ? 0.5 : 0.0;
    const providerIdx = providerMap.get(i) ?? -1;
    const isAccent = accentIndices.has(i);
    const isLockedEdge = i === count - 2;
    const phase = i * 0.42;
    const speedMul = 0.88 + 0.24 * Math.sin(i * 0.73 + 0.5);
    const priority =
      isAccent || providerIdx >= 0 ? 0 : i % 2 === 0 ? 1 : 2;

    threads.push({
      index: i,
      xNorm,
      layer,
      phase,
      speedMul,
      isAccent,
      isLockedEdge,
      providerIdx,
      priority,
    });
  }

  return threads;
}

/**
 * Draws ONE continuous Catmull-Rom -> cubic Bezier silk spline through (xs, ys)[0..drawCount-1].
 * Supports smooth fractional tip interpolation during the 160–680ms downward reveal (zero dashes/steps).
 */
function traceSmoothSpline(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  totalPoints: number,
  drawRatio = 1
) {
  if (drawRatio <= 0.002 || totalPoints < 2) return;
  const maxFloatIdx = clamp(drawRatio, 0, 1) * (totalPoints - 1);
  const fullSegs = Math.floor(maxFloatIdx);
  const frac = maxFloatIdx - fullSegs;

  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);

  for (let i = 0; i < fullSegs; i++) {
    const p0 = i > 0 ? i - 1 : i;
    const p1 = i;
    const p2 = i + 1;
    const p3 = i + 2 < totalPoints ? i + 2 : i + 1;

    const cp1x = xs[p1] + (xs[p2] - xs[p0]) / 6;
    const cp1y = ys[p1] + (ys[p2] - ys[p0]) / 6;
    const cp2x = xs[p2] - (xs[p3] - xs[p1]) / 6;
    const cp2y = ys[p2] - (ys[p3] - ys[p1]) / 6;

    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, xs[p2], ys[p2]);
  }

  if (frac > 0.002 && fullSegs < totalPoints - 1) {
    const p1 = fullSegs;
    const p2 = fullSegs + 1;
    const tipX = xs[p1] + (xs[p2] - xs[p1]) * frac;
    const tipY = ys[p1] + (ys[p2] - ys[p1]) * frac;
    ctx.lineTo(tipX, tipY);
  }

  ctx.stroke();
}

export function WeaveCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { resolvedTheme } = useTheme();
  const isDarkRef = useRef(true);
  const redrawStaticRef = useRef<(() => void) | null>(null);
  const [canvasReady, setCanvasReady] = useState(false);

  useEffect(() => {
    isDarkRef.current = resolvedTheme !== 'light';
    redrawStaticRef.current?.();
  }, [resolvedTheme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d', { alpha: true, desynchronized: false });
    if (!ctx) return;

    const staticMode = isStaticMotionPreferred();
    const finePointer = isFinePointerDevice();

    let isMobileViewport = window.innerWidth < 640;
    let threads = buildThreadConfigs(isMobileViewport);
    let pointCount = FULL_POINTS;
    let densityScale = 1.0;

    // Pre-allocated point buffers (zero GC churn per frame)
    const xs = new Float32Array(FULL_POINTS);
    const ys = new Float32Array(FULL_POINTS);

    // Anchor geometry & smoothly cross-faded state weights (650–850ms damped interpolation)
    const targetAnchorRects = new Float32Array(ANCHOR_COUNT * 4);
    const smoothAnchorRects = new Float32Array(ANCHOR_COUNT * 4);
    const targetAnchorWeights = new Float32Array(ANCHOR_COUNT);
    const smoothAnchorWeights = new Float32Array(ANCHOR_COUNT);

    // Top Loom-Head provider anchor coordinates (in viewport CSS px) + Hero Console top anchor
    const providerAnchorX = new Float32Array(PROVIDER_COUNT);
    let providerAnchorY = 82;
    let hasProviderAnchors = false;
    let heroConsoleTopY = 520;
    let heroConsoleLeftX = 240;
    let heroConsoleRightX = 1200;
    let heroPresence = 1;

    // Visible [data-readable] copy regions (including right-aligned paragraphs in 06 Control & 07 Preview)
    let visibleReadables: ReadableEllipse[] = [];

    let cachedAnchors: (HTMLElement | null)[] = [];
    let cachedProviders: (HTMLElement | null)[] = [];
    let cachedHeroConsole: HTMLElement | null = null;
    let cachedReadables: HTMLElement[] = [];

    const refreshDomCache = () => {
      cachedAnchors = ANCHOR_NAMES.map((name) =>
        document.querySelector<HTMLElement>(`[data-weave-anchor="${name}"]`)
      );
      cachedProviders = PROVIDER_IDS.map((id) =>
        document.querySelector<HTMLElement>(`[data-provider-anchor="${id}"]`)
      );
      cachedHeroConsole = document.querySelector<HTMLElement>(
        '[data-hero-console-anchor="true"]'
      );
      cachedReadables = Array.from(
        document.querySelectorAll<HTMLElement>('[data-readable="true"]')
      );
    };
    refreshDomCache();

    // Native Retina sharpness: NEVER drop below Math.min(devicePixelRatio, 2)
    let cssWidth = Math.max(1, window.innerWidth);
    let cssHeight = Math.max(1, window.innerHeight);
    let nativeDpr = Math.min(window.devicePixelRatio || 1, 2);

    let isOnscreen = true;
    let firstFrameDrawn = false;
    let rectsDirty = true;
    let lastRectMeasureMs = -1000;
    const mountTimeMs = performance.now();
    let elapsedTimeSec = 0;

    // Critically damped scroll progress & velocity
    let prevScrollY = window.scrollY;
    let smoothScrollProgress = 0;
    let smoothScrollVel = 0;
    let scrollVelDeriv = 0;

    // Fluid spring-damped pointer follower (fine pointer only, disabled on touch)
    let pointerActive = false;
    let targetPtrX = -9999;
    let targetPtrY = -9999;
    let smoothPtrX = -9999;
    let smoothPtrY = -9999;
    let ptrInfluence = 0;

    // Click ripples + targeted provider-to-console Gaussian light pulses
    const ripples: ClickRipple[] = [];
    const providerPulses: ProviderPulse[] = [];

    // Section 07 scene-change pulse, launch weave tighten, optional zero-gravity
    let scenePulseStartSec = -10;
    let targetScenePhase = 0;
    let smoothScenePhase = 0;
    let tightenStartMs = -1;
    let tightenDurationMs = 540;
    let targetGravity = 0;
    let smoothGravity = 0;

    // Watchdog (density/points ONLY — NEVER downgrades DPR below native 2x!)
    let lastFrameTime = mountTimeMs;
    let sampleCount = 0;
    let accumDt = 0;
    let accumWork = 0;
    let consecutiveSlowWindows = 0;
    let unsubSharedRaf: (() => void) | null = null;

    const getDominantState = (): string => {
      let bestIdx = -1;
      let bestW = 0.22;
      for (let i = 0; i < ANCHOR_COUNT; i++) {
        if (smoothAnchorWeights[i] > bestW) {
          bestW = smoothAnchorWeights[i];
          bestIdx = i;
        }
      }
      return bestIdx >= 0 ? ANCHOR_NAMES[bestIdx] : 'hero';
    };

    const getActiveThreadList = (): ThreadConfig[] => {
      if (densityScale >= 0.99) return threads;
      const keepCount = Math.max(14, Math.round(threads.length * densityScale));
      return threads
        .slice()
        .sort((a, b) => a.priority - b.priority || a.index - b.index)
        .slice(0, keepCount)
        .sort((a, b) => a.index - b.index);
    };

    const resize = () => {
      nativeDpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextMobile = window.innerWidth < 640;
      if (nextMobile !== isMobileViewport) {
        isMobileViewport = nextMobile;
        threads = buildThreadConfigs(isMobileViewport);
      }
      cssWidth = Math.max(
        1,
        Math.floor(container.clientWidth || window.innerWidth)
      );
      cssHeight = Math.max(
        1,
        Math.floor(container.clientHeight || window.innerHeight)
      );
      const pixelW = Math.floor(cssWidth * nativeDpr);
      const pixelH = Math.floor(cssHeight * nativeDpr);
      if (canvas.width !== pixelW || canvas.height !== pixelH) {
        canvas.width = pixelW;
        canvas.height = pixelH;
      }
      container.setAttribute('data-weave-dpr', String(nativeDpr));
      container.setAttribute('data-weave-threads', String(threads.length));
      container.setAttribute('data-weave-points', String(pointCount));
      rectsDirty = true;
    };

    const measureDomRects = (nowMs: number, force = false) => {
      if (!force && nowMs - lastRectMeasureMs < RECT_MEASURE_THROTTLE_MS) {
        return;
      }
      lastRectMeasureMs = nowMs;
      rectsDirty = false;
      const vw = Math.max(1, cssWidth);
      const vh = Math.max(1, cssHeight);

      if (
        cachedAnchors.length < ANCHOR_COUNT ||
        cachedProviders.length < PROVIDER_COUNT
      ) {
        refreshDomCache();
      }

      // 1. Measure 5 top Loom-Head provider anchors + Hero Console target
      let foundProviders = 0;
      let ySum = 0;
      for (let p = 0; p < PROVIDER_COUNT; p++) {
        let el = cachedProviders[p];
        if (!el || !el.isConnected) {
          el = document.querySelector<HTMLElement>(
            `[data-provider-anchor="${PROVIDER_IDS[p]}"]`
          );
          cachedProviders[p] = el;
        }
        if (el) {
          const r = el.getBoundingClientRect();
          providerAnchorX[p] = r.left + r.width * 0.5;
          ySum += r.bottom + 2;
          foundProviders += 1;
        }
      }
      hasProviderAnchors = foundProviders === PROVIDER_COUNT;
      if (hasProviderAnchors) {
        providerAnchorY = ySum / foundProviders;
      }

      if (!cachedHeroConsole || !cachedHeroConsole.isConnected) {
        cachedHeroConsole = document.querySelector<HTMLElement>(
          '[data-hero-console-anchor="true"]'
        );
      }
      if (cachedHeroConsole) {
        const cr = cachedHeroConsole.getBoundingClientRect();
        heroConsoleTopY = cr.top;
        heroConsoleLeftX = cr.left;
        heroConsoleRightX = cr.right;
      }

      // Hero presence smoothly fades out as visitor scrolls past first deck
      heroPresence = clamp(1 - window.scrollY / Math.max(1, vh * 0.65), 0, 1);

      // 2. Measure 5 scroll-state section anchors
      for (let i = 0; i < ANCHOR_COUNT; i++) {
        let el = cachedAnchors[i];
        if (!el || !el.isConnected) {
          el = document.querySelector<HTMLElement>(
            `[data-weave-anchor="${ANCHOR_NAMES[i]}"]`
          );
          cachedAnchors[i] = el;
        }
        const base = i * 4;
        if (!el) {
          targetAnchorRects[base] = -2;
          targetAnchorRects[base + 1] = -2;
          targetAnchorRects[base + 2] = -2;
          targetAnchorRects[base + 3] = -2;
          targetAnchorWeights[i] = 0;
          continue;
        }
        const rect = el.getBoundingClientRect();
        targetAnchorRects[base] = rect.left / vw;
        targetAnchorRects[base + 1] = rect.top / vh;
        targetAnchorRects[base + 2] = rect.right / vw;
        targetAnchorRects[base + 3] = rect.bottom / vh;

        const centerNorm = ((rect.top + rect.bottom) * 0.5) / vh;
        const distFromMid = Math.abs(centerNorm - 0.5);
        const rawW = clamp(1 - distFromMid / 0.66, 0, 1);
        targetAnchorWeights[i] = rawW * rawW * (3 - 2 * rawW);
      }

      // 3. Measure visible [data-readable] regions (including right-aligned copy in 06 Control & 07 Preview)
      if (cachedReadables.length === 0) {
        cachedReadables = Array.from(
          document.querySelectorAll<HTMLElement>('[data-readable="true"]')
        );
      }
      const nextReadables: ReadableEllipse[] = [];
      for (let i = 0; i < cachedReadables.length; i++) {
        const el = cachedReadables[i];
        if (!el.isConnected) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 20 || r.height < 16) continue;
        if (r.bottom < -40 || r.top > vh + 40) continue;
        nextReadables.push({
          cx: r.left + r.width * 0.5,
          cy: r.top + r.height * 0.5,
          rx: Math.max(96, r.width * 0.68 + 40),
          ry: Math.max(54, r.height * 0.78 + 30),
        });
        if (nextReadables.length >= READABLE_MAX) break;
      }
      visibleReadables = nextReadables;
    };

    const renderWeave = (
      nowMs: number,
      dtMs: number,
      staticComposed: boolean
    ) => {
      const dtSec = clamp(dtMs * 0.001, 0.001, 0.05);

      if (rectsDirty || staticComposed) {
        measureDomRects(nowMs, !firstFrameDrawn || staticComposed);
        if (!firstFrameDrawn || staticComposed) {
          smoothAnchorRects.set(targetAnchorRects);
          smoothAnchorWeights.set(targetAnchorWeights);
        }
      }

      let scenePulseValue = 0;
      if (!staticComposed) {
        elapsedTimeSec += dtSec;

        const currentScrollY = window.scrollY;
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const rawProgress = clamp(currentScrollY / maxScroll, 0, 1);
        const rawVel = (currentScrollY - prevScrollY) / Math.max(8, dtMs);
        prevScrollY = currentScrollY;
        const targetVel = clamp(rawVel / 2.4, -1, 1);

        smoothScrollProgress +=
          (rawProgress - smoothScrollProgress) * (1 - Math.exp(-dtSec * 10));

        const omega = 9.0;
        const f = 1 + 2 * dtSec * omega;
        const oo = omega * omega;
        const hoo = dtSec * oo;
        const hhoo = dtSec * hoo;
        const detInv = 1 / (f + hhoo);
        const nextVel =
          (f * smoothScrollVel + dtSec * scrollVelDeriv + hhoo * targetVel) *
          detInv;
        const nextDeriv =
          (scrollVelDeriv + hoo * (targetVel - smoothScrollVel)) * detInv;
        smoothScrollVel = Math.abs(nextVel) < 0.0005 ? 0 : nextVel;
        scrollVelDeriv = Math.abs(nextDeriv) < 0.0005 ? 0 : nextDeriv;

        // 650–850ms damped cross-fade between the 6 scroll states (tau = 0.25s -> 95% in 750ms)
        const stateAlpha = 1 - Math.exp(-dtSec / 0.25);
        const rectAlpha = 1 - Math.exp(-dtSec / 0.12);
        for (let i = 0; i < ANCHOR_COUNT; i++) {
          smoothAnchorWeights[i] +=
            (targetAnchorWeights[i] - smoothAnchorWeights[i]) * stateAlpha;
          const b = i * 4;
          smoothAnchorRects[b] +=
            (targetAnchorRects[b] - smoothAnchorRects[b]) * rectAlpha;
          smoothAnchorRects[b + 1] +=
            (targetAnchorRects[b + 1] - smoothAnchorRects[b + 1]) * rectAlpha;
          smoothAnchorRects[b + 2] +=
            (targetAnchorRects[b + 2] - smoothAnchorRects[b + 2]) * rectAlpha;
          smoothAnchorRects[b + 3] +=
            (targetAnchorRects[b + 3] - smoothAnchorRects[b + 3]) * rectAlpha;
        }

        const targetInf = pointerActive ? 1 : 0;
        ptrInfluence += (targetInf - ptrInfluence) * (1 - Math.exp(-dtSec * 9.5));
        if (pointerActive) {
          if (smoothPtrX < -1000) {
            smoothPtrX = targetPtrX;
            smoothPtrY = targetPtrY;
          } else {
            const pAlpha = 1 - Math.exp(-dtSec * 14);
            smoothPtrX += (targetPtrX - smoothPtrX) * pAlpha;
            smoothPtrY += (targetPtrY - smoothPtrY) * pAlpha;
          }
        }

        for (let r = ripples.length - 1; r >= 0; r--) {
          if (elapsedTimeSec - ripples[r].startTimeSec > 1.45) {
            ripples.splice(r, 1);
          }
        }
        for (let p = providerPulses.length - 1; p >= 0; p--) {
          const pp = providerPulses[p];
          if (elapsedTimeSec - pp.startTimeSec > pp.durationSec + 0.1) {
            providerPulses.splice(p, 1);
          }
        }

        smoothScenePhase +=
          (targetScenePhase - smoothScenePhase) * (1 - Math.exp(-dtSec / 0.28));
        const pulseElapsed = elapsedTimeSec - scenePulseStartSec;
        if (pulseElapsed >= 0 && pulseElapsed < 0.85) {
          const pNorm = pulseElapsed / 0.85;
          scenePulseValue = Math.pow(1 - pNorm, 2.2);
        }

        smoothGravity +=
          (targetGravity - smoothGravity) * (1 - Math.exp(-dtSec / 0.16));
        if (Math.abs(targetGravity - smoothGravity) < 0.002) {
          smoothGravity = targetGravity;
        }
      }

      // First-deck smooth downward draw-in (160–680ms after mount; immediate 1.0 under reduced-motion or after scroll)
      let drawDownRatio = 1;
      if (!staticComposed && window.scrollY < 40) {
        const sinceMountMs = nowMs - mountTimeMs;
        if (sinceMountMs < 680) {
          const rawDraw = clamp((sinceMountMs - 160) / 520, 0, 1);
          drawDownRatio = 1 - Math.pow(1 - rawDraw, 3);
        }
      }

      let tightenVal = 0;
      if (!staticComposed && tightenStartMs >= 0) {
        const el = Math.max(0, nowMs - tightenStartMs);
        const t = clamp(el / Math.max(200, tightenDurationMs), 0, 1);
        tightenVal = 1 - Math.pow(1 - t, 3);
      }

      const tSec = staticComposed ? 4.2 : elapsedTimeSec;
      const w = cssWidth;
      const h = cssHeight;
      const nPts = pointCount;
      const isDark = isDarkRef.current;

      // Reserve rightmost 36px gutter behind fixed Telemetry Rail (>= 1280px)
      const rightRailActive = w >= 1280;
      const maxX = rightRailActive ? w - (RIGHT_RAIL_CLEARANCE_PX + 6) : w - 8;

      const wRoute = smoothAnchorWeights[0];
      const wCompare = smoothAnchorWeights[1];
      const wCanvas = smoothAnchorWeights[2];
      const wStudio = smoothAnchorWeights[3];
      const wControl = smoothAnchorWeights[4];

      ctx.setTransform(nativeDpr, 0, 0, nativeDpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const baseRgb = isDark ? '232, 228, 218' : '38, 34, 30';
      const accentRgb = isDark ? '255, 86, 48' : '212, 58, 26';
      const baseAlphaInner = isDark ? 0.16 : 0.18;
      const baseAlphaEdge = isDark ? 0.30 : 0.34;
      const accentBaseAlpha = isDark ? 0.38 : 0.44;

      const activeThreads = getActiveThreadList();
      const yPad = 14;
      const ptrRadiusSq = POINTER_RADIUS_PX * POINTER_RADIUS_PX;

      for (let ti = 0; ti < activeThreads.length; ti++) {
        const th = activeThreads[ti];
        const lineNorm = th.xNorm;
        const distFromCenter = Math.abs(lineNorm - 0.5);
        const edgeWeight = smoothstep(0.18, 0.46, distFromCenter);
        const driftScale = (0.72 + th.layer * 0.52) * th.speedMul;
        const marginBoost = 0.62 + 0.68 * edgeWeight;

        const isProviderThread =
          th.providerIdx >= 0 && hasProviderAnchors && heroPresence > 0.01;
        const anchorStartX = isProviderThread
          ? providerAnchorX[th.providerIdx]
          : lineNorm * maxX;

        // Check active targeted pulse on this provider thread (chip click / Preview Route)
        let activeProviderPulseNorm = -1;
        let activeProviderPulseStrength = 0;
        if (th.providerIdx >= 0 && providerPulses.length > 0 && !staticComposed) {
          for (let ppIdx = 0; ppIdx < providerPulses.length; ppIdx++) {
            const pp = providerPulses[ppIdx];
            if (pp.providerIdx !== th.providerIdx) continue;
            const age = elapsedTimeSec - pp.startTimeSec;
            if (age >= 0 && age <= pp.durationSec) {
              const p = age / pp.durationSec;
              // Ease-in-out travel from top provider tick (y ~ anchorY) down into Hero Console
              const eased =
                p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
              const startNorm = clamp(providerAnchorY / Math.max(1, h), 0.04, 0.25);
              const endNorm = clamp(
                (heroConsoleTopY + 140) / Math.max(1, h),
                0.55,
                0.96
              );
              activeProviderPulseNorm = startNorm + (endNorm - startNorm) * eased;
              activeProviderPulseStrength = Math.sin(p * Math.PI);
              break;
            }
          }
        }

        let minPtrDistSq = Infinity;
        const checkPtr = finePointer && !staticComposed && ptrInfluence > 0.01;

        // Provider threads start right at the top datum tick when Hero is visible
        const startY =
          isProviderThread && heroPresence > 0.5
            ? Math.max(-yPad, providerAnchorY - 2)
            : -yPad;
        const threadSpan = h + yPad - startY;

        for (let pi = 0; pi < nPts; pi++) {
          const yNorm = pi / (nPts - 1);
          const yPx = startY + yNorm * threadSpan;
          const screenYNorm = clamp(yPx / Math.max(1, h), 0, 1);

          const w1 =
            Math.sin(
              screenYNorm * 2.4 -
                tSec * 0.52 * driftScale +
                smoothScrollProgress * 4.4 +
                th.phase +
                smoothScenePhase * 0.6
            ) * 11.5;
          const w2 =
            Math.cos(
              screenYNorm * 1.25 +
                tSec * 0.183 * driftScale -
                smoothScrollProgress * 1.8 +
                th.phase * 0.55
            ) * 6.2;
          const w3 =
            Math.sin(
              screenYNorm * 0.78 + tSec * 0.091 * driftScale + lineNorm * 5.2
            ) * 3.1;

          const fabricOffsetPx =
            (w1 + w2 + w3) * marginBoost * (1 - wControl * 0.94);

          let xPx = lineNorm * maxX + fabricOffsetPx;

          // Loom-Head Convergence for the 5 verified provider harness threads:
          // Pin top exactly to provider tick X -> frame headline softly -> converge into Hero Console below
          if (isProviderThread) {
            const consoleW = Math.max(260, heroConsoleRightX - heroConsoleLeftX);
            const consoleTargetX =
              heroConsoleLeftX +
              consoleW * (0.14 + (th.providerIdx / (PROVIDER_COUNT - 1)) * 0.72);
            const topPin = 1 - smoothstep(0.0, 0.32, screenYNorm);
            const consolePull = smoothstep(0.32, 0.72, screenYNorm);
            // Gentle waist framing around headline (outer providers frame outward slightly, center settles calmly)
            const relFromMid = (th.providerIdx - 2) / 2; // -1 .. +1
            const headlineArch =
              Math.exp(-Math.pow((screenYNorm - 0.30) / 0.16, 2)) *
              relFromMid *
              28;
            const loomX =
              anchorStartX * (1 - consolePull) +
              consoleTargetX * consolePull +
              headlineArch +
              fabricOffsetPx * (1 - topPin * 0.92) * 0.35;
            xPx += (loomX - xPx) * heroPresence;
          }

          // Smooth trailing scroll-velocity silk stretch
          const velBell = Math.sin(screenYNorm * Math.PI);
          xPx +=
            smoothScrollVel *
            velBell *
            16 *
            (0.5 + th.layer * 0.65) *
            (1 - wControl * 0.72);

          // 02 · ROUTE: fan warp threads smoothly toward 3 route nodes
          if (wRoute > 0.004) {
            const rl = smoothAnchorRects[0];
            const rt = smoothAnchorRects[1];
            const rr = smoothAnchorRects[2];
            const rb = smoothAnchorRects[3];
            const cardCy = clamp((rt + rb) * 0.5, 0.16, 0.84);
            const nodeIdx = Math.min(2, Math.floor(lineNorm * 3));
            const nodeNormX =
              rl + (rr - rl) * (0.16 + (nodeIdx / 2) * 0.68);
            const dy = (screenYNorm - cardCy) / 0.30;
            const yBell = Math.exp(-(dy * dy));
            const targetPx =
              (lineNorm + (nodeNormX - lineNorm) * yBell * 0.66) * maxX +
              fabricOffsetPx * 0.42;
            xPx += (targetPx - xPx) * wRoute;
          }

          // 03 · COMPARE: gather into clean parallel bundles aligned with the two arena lanes
          if (wCompare > 0.004) {
            const cl = smoothAnchorRects[4];
            const cr = smoothAnchorRects[6];
            const cardW = Math.max(0.2, cr - cl);
            const laneA = cl + cardW * 0.25;
            const laneB = cl + cardW * 0.75;
            const marginL = Math.max(0.055, cl * 0.52);
            const marginR = Math.min(0.92, cr + (0.96 - cr) * 0.48);
            const bundleNorm =
              lineNorm < 0.25
                ? marginL
                : lineNorm < 0.5
                  ? laneA
                  : lineNorm < 0.75
                    ? laneB
                    : marginR;
            const localSpread = ((lineNorm * 4) % 1 - 0.5) * 0.068;
            const targetPx =
              (bundleNorm + localSpread) * maxX + fabricOffsetPx * 0.30;
            xPx += (targetPx - xPx) * wCompare;
          }

          // 04 · CANVAS: sweep cleanly around the Canvas card rect
          if (wCanvas > 0.004) {
            const nl = smoothAnchorRects[8];
            const nt = smoothAnchorRects[9];
            const nr = smoothAnchorRects[10];
            const nb = smoothAnchorRects[11];
            const padX = 0.024;
            const padY = 0.04;
            const inY =
              smoothstep(nt - padY, nt + 0.02, screenYNorm) *
              (1 - smoothstep(nb - 0.02, nb + padY, screenYNorm));
            const cx = (nl + nr) * 0.5;
            const halfW = Math.max(0.14, (nr - nl) * 0.5 + padX);
            const rel = lineNorm - cx;
            let targetNorm = lineNorm;
            if (Math.abs(rel) < halfW * 1.32) {
              const side = rel < 0 ? -1 : 1;
              const edgeHug = cx + side * (halfW + Math.abs(rel) * 0.14);
              targetNorm = lineNorm + (edgeHug - lineNorm) * inY * 0.92;
            }
            const targetPx = targetNorm * maxX + fabricOffsetPx * 0.24;
            xPx += (targetPx - xPx) * wCanvas;
          }

          // 05 · STUDIO: align outer film rails with subtle rhythmic sprocket cadence
          if (wStudio > 0.004) {
            const sl = smoothAnchorRects[12];
            const st = smoothAnchorRects[13];
            const sr = smoothAnchorRects[14];
            const sb = smoothAnchorRects[15];
            const inY =
              smoothstep(st - 0.04, st + 0.02, screenYNorm) *
              (1 - smoothstep(sb - 0.02, sb + 0.04, screenYNorm));
            const railL = Math.max(0.04, sl - 0.026);
            const railR = Math.min(0.92, sr + 0.026);
            const dL = Math.abs(lineNorm - railL);
            const dR = Math.abs(lineNorm - railR);
            const nearRail = smoothstep(0.075, 0, Math.min(dL, dR));
            const snappedNorm =
              dL < dR
                ? lineNorm + (railL - lineNorm) * nearRail * 0.52
                : lineNorm + (railR - lineNorm) * nearRail * 0.52;
            const sprocketMicro =
              nearRail *
              inY *
              Math.sin(screenYNorm * Math.PI * 26 - smoothScrollProgress * 10) *
              2.6;
            const targetPx =
              snappedNorm * maxX + fabricOffsetPx * 0.22 + sprocketMicro;
            xPx += (targetPx - xPx) * wStudio;
          }

          // 06 · CONTROL: ordered vertical architectural lattice
          if (wControl > 0.004) {
            const targetPx = lineNorm * maxX;
            xPx += (targetPx - xPx) * wControl;
          }

          // Launch weave-tightening transition
          if (tightenVal > 0.002) {
            const tightPx = (0.5 + (lineNorm - 0.5) * 0.24) * w;
            xPx += (tightPx - xPx) * tightenVal * 0.85;
          }

          // Optional Zero-Gravity release
          if (smoothGravity > 0.002) {
            const gWave =
              (Math.sin(screenYNorm * 3.4 + tSec * 0.92 + th.phase * 1.8) * 58 +
                Math.cos(screenYNorm * 1.9 - tSec * 0.6 + lineNorm * 8.4) * 28) *
              smoothGravity *
              (0.6 + th.layer * 0.45);
            xPx += gWave;
          }

          // Fine-pointer spring-damped Gaussian bowing (max ~15px, zero kinks)
          if (checkPtr) {
            const dx = xPx - smoothPtrX;
            const dy = yPx - smoothPtrY;
            const dSq = dx * dx + dy * dy;
            if (dSq < minPtrDistSq) minPtrDistSq = dSq;
            if (dSq < ptrRadiusSq * 3.2) {
              const gauss = Math.exp(-dSq / (ptrRadiusSq * 0.72));
              const sign = dx === 0 ? 1 : Math.tanh(dx / 46);
              xPx +=
                sign *
                gauss *
                POINTER_MAX_BOW_PX *
                ptrInfluence *
                (0.65 + th.layer * 0.35);
            }
          }

          // Click damped traveling ripple along nearby threads
          if (!staticComposed && ripples.length > 0) {
            for (let r = 0; r < ripples.length; r++) {
              const rip = ripples[r];
              const age = tSec - rip.startTimeSec;
              if (age < 0 || age > 1.45) continue;
              const rx = xPx - rip.x;
              const ry = yPx - rip.y;
              const dist = Math.hypot(rx, ry);
              const waveFront = age * 460;
              const band = dist - waveFront;
              const env =
                Math.exp(-(band * band) / (68 * 68)) *
                Math.exp(-age * 2.4) *
                Math.exp(-(rx * rx) / (260 * 260));
              if (env > 0.003) {
                const sign = rx === 0 ? 1 : Math.tanh(rx / 36);
                xPx +=
                  sign *
                  Math.sin(band * 0.065) *
                  env *
                  13 *
                  rip.strength;
              }
            }
          }

          // Strictly keep weave threads clear of rightmost 36px Telemetry Rail gutter on >= 1280px
          if (rightRailActive && xPx > maxX) {
            xPx = maxX;
          }

          xs[pi] = xPx;
          ys[pi] = yPx;
        }

        const ptrProx =
          checkPtr && minPtrDistSq < ptrRadiusSq * 1.4
            ? Math.exp(-minPtrDistSq / (ptrRadiusSq * 0.55)) * ptrInfluence
            : 0;

        const hasActiveProviderPulse = activeProviderPulseStrength > 0.01;
        ctx.lineWidth =
          hasActiveProviderPulse
            ? 1.45
            : th.isAccent || (th.isLockedEdge && wControl > 0.4)
              ? 1.15
              : 1;

        if (hasActiveProviderPulse) {
          // Targeted Signal Vermilion Gaussian light pulse descending from provider tick into Hero Console
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          const sigmaSq2 = 2 * 0.075 * 0.075;
          const baseA = isDark ? 0.22 : 0.24;
          const stops = 20;
          for (let s = 0; s <= stops; s++) {
            const u = s / stops;
            const d = u - activeProviderPulseNorm;
            const g =
              Math.exp(-(d * d) / sigmaSq2) * activeProviderPulseStrength;
            const endTaper = smoothstep(1.0, 0.88, u);
            if (g > 0.06) {
              const a = clamp((baseA + g * 0.76) * endTaper, 0, 0.94);
              grad.addColorStop(u, `rgba(${accentRgb}, ${a.toFixed(3)})`);
            } else {
              grad.addColorStop(
                u,
                `rgba(${baseRgb}, ${(baseA * endTaper).toFixed(3)})`
              );
            }
          }
          ctx.strokeStyle = grad;
        } else if (th.isAccent || (th.isLockedEdge && wControl > 0.35)) {
          // Signal Vermilion accent thread: tapered ends + smooth Gaussian arc-length brightness band
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          const pulseSpeed = 0.14 + (th.index % 3) * 0.03;
          const pulseY = ((tSec * pulseSpeed + th.phase * 0.23) % 1 + 1) % 1;
          const sigmaSq2 = 2 * 0.088 * 0.088;
          const sceneY = 1 - scenePulseValue;
          const lockedMul = th.isLockedEdge ? wControl * 0.35 : 0;

          const stops = 18;
          for (let s = 0; s <= stops; s++) {
            const u = s / stops;
            const endTaper =
              smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u);
            const rawD = Math.abs(u - pulseY);
            const wrapD = Math.min(rawD, 1 - rawD);
            const gaussPulse =
              Math.exp(-(wrapD * wrapD) / sigmaSq2) * (1 - wControl * 0.72);

            let sceneGauss = 0;
            if (scenePulseValue > 0.01) {
              const sd = u - sceneY;
              sceneGauss =
                Math.exp(-(sd * sd) / (2 * 0.095 * 0.095)) * scenePulseValue;
            }

            const a =
              endTaper *
              clamp(
                accentBaseAlpha +
                  lockedMul +
                  gaussPulse * 0.48 +
                  sceneGauss * 0.44 +
                  ptrProx * 0.28,
                0,
                0.92
              );
            grad.addColorStop(u, `rgba(${accentRgb}, ${a.toFixed(3)})`);
          }
          ctx.strokeStyle = grad;
        } else {
          // Base silk thread (provider harness threads get subtle crispness at their top tick)
          const harnessBonus = isProviderThread ? 0.06 * heroPresence : 0;
          const threadAlpha = clamp(
            baseAlphaInner +
              (baseAlphaEdge - baseAlphaInner) * edgeWeight +
              harnessBonus +
              (th.layer - 0.5) * 0.04 +
              ptrProx * 0.24,
            0.08,
            0.62
          );

          const grad = ctx.createLinearGradient(0, 0, 0, h);
          const topA = isProviderThread
            ? (threadAlpha * 0.92).toFixed(3)
            : (threadAlpha * 0.35).toFixed(3);
          const bodyA = threadAlpha.toFixed(3);
          const botA = (threadAlpha * 0.35).toFixed(3);
          grad.addColorStop(0, `rgba(${baseRgb}, ${topA})`);
          grad.addColorStop(0.14, `rgba(${baseRgb}, ${bodyA})`);
          grad.addColorStop(0.88, `rgba(${baseRgb}, ${bodyA})`);
          grad.addColorStop(1, `rgba(${baseRgb}, ${botA})`);
          ctx.strokeStyle = grad;
        }

        traceSmoothSpline(ctx, xs, ys, nPts, drawDownRatio);
      }

      // 1. Soft feathered radial center legibility mask (NO hard rectangular cutout box!)
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      const cx = w * 0.5;
      const cy = h * 0.48;
      const rx = Math.max(220, w * 0.44);
      const ry = Math.max(220, h * 0.54);
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      const maskGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      maskGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.72)');
      maskGrad.addColorStop(0.38, 'rgba(0, 0, 0, 0.56)');
      maskGrad.addColorStop(0.68, 'rgba(0, 0, 0, 0.22)');
      maskGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0.05)');
      maskGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = maskGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // 2. Soft elliptical [data-readable] attenuation (keeps right-aligned copy in 06 Control & 07 Preview <= 6–8% alpha)
      if (visibleReadables.length > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < visibleReadables.length; i++) {
          const reg = visibleReadables[i];
          ctx.save();
          ctx.translate(reg.cx, reg.cy);
          ctx.scale(1, reg.ry / reg.rx);
          const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, reg.rx);
          rg.addColorStop(0.0, 'rgba(0, 0, 0, 0.78)');
          rg.addColorStop(0.55, 'rgba(0, 0, 0, 0.58)');
          rg.addColorStop(0.82, 'rgba(0, 0, 0, 0.18)');
          rg.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(0, 0, reg.rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }

      // 3. Spotless rightmost 36px gutter behind fixed Telemetry Rail (>= 1280px)
      if (rightRailActive) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const railGrad = ctx.createLinearGradient(
          w - (RIGHT_RAIL_CLEARANCE_PX + 14),
          0,
          w - RIGHT_RAIL_CLEARANCE_PX,
          0
        );
        railGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        railGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
        ctx.fillStyle = railGrad;
        ctx.fillRect(
          w - (RIGHT_RAIL_CLEARANCE_PX + 14),
          0,
          RIGHT_RAIL_CLEARANCE_PX + 14,
          h
        );
        ctx.restore();
      }

      if (!firstFrameDrawn) {
        firstFrameDrawn = true;
        setCanvasReady(true);
      }
    };

    // Reduced-motion / Save-Data: crisp static composed silk weave at native 2x DPR (no rAF loop)
    if (staticMode) {
      let settleTimer = 0;
      const drawStatic = () => {
        resize();
        renderWeave(performance.now(), 16.67, true);
      };
      redrawStaticRef.current = drawStatic;
      drawStatic();

      const onStaticScrollOrResize = () => {
        window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(drawStatic, 90);
      };
      window.addEventListener('scroll', onStaticScrollOrResize, {
        passive: true,
      });
      window.addEventListener('resize', onStaticScrollOrResize, {
        passive: true,
      });

      return () => {
        redrawStaticRef.current = null;
        window.clearTimeout(settleTimer);
        window.removeEventListener('scroll', onStaticScrollOrResize);
        window.removeEventListener('resize', onStaticScrollOrResize);
      };
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (!finePointer || event.pointerType === 'touch') return;
      targetPtrX = event.clientX;
      targetPtrY = event.clientY;
      pointerActive = true;
    };

    const handlePointerLeave = () => {
      pointerActive = false;
    };

    const handleClick = (event: MouseEvent) => {
      if (!finePointer || !isOnscreen) return;
      ripples.push({
        x: event.clientX,
        y: event.clientY,
        startTimeSec: elapsedTimeSec,
        strength: 1.0,
      });
      if (ripples.length > 4) ripples.shift();
    };

    const handleScroll = () => {
      rectsDirty = true;
    };

    const handleWeavePulse = (event: Event) => {
      if (!isOnscreen) return;
      const custom = event as CustomEvent<{
        toX?: number;
        toY?: number;
      }>;
      const x = (custom.detail?.toX ?? 0.5) * cssWidth;
      const y = (custom.detail?.toY ?? 0.65) * cssHeight;
      ripples.push({
        x,
        y,
        startTimeSec: elapsedTimeSec,
        strength: 0.9,
      });
      if (ripples.length > 4) ripples.shift();
    };

    const handleHeroProviderPulse = (event: Event) => {
      if (!isOnscreen) return;
      const custom = event as CustomEvent<{ providers?: HeroProviderId[] }>;
      const list = custom.detail?.providers;
      if (!Array.isArray(list)) return;
      for (const id of list) {
        const idx = PROVIDER_IDS.indexOf(id);
        if (idx >= 0) {
          providerPulses.push({
            providerIdx: idx,
            startTimeSec: elapsedTimeSec,
            durationSec: 0.95,
          });
        }
      }
      if (providerPulses.length > 10) {
        providerPulses.splice(0, providerPulses.length - 10);
      }
    };

    const handleScenePulse = () => {
      if (!isOnscreen) return;
      scenePulseStartSec = elapsedTimeSec;
      targetScenePhase += 0.45;
    };

    const handleWeaveTighten = (event: Event) => {
      const custom = event as CustomEvent<{ durationMs?: number }>;
      tightenDurationMs = custom.detail?.durationMs ?? 540;
      tightenStartMs = performance.now();
    };

    const handleWeaveGravity = (event: Event) => {
      const custom = event as CustomEvent<{ active?: boolean }>;
      targetGravity = custom.detail?.active ? 1 : 0;
    };

    const stopLoop = () => {
      if (unsubSharedRaf) {
        unsubSharedRaf();
        unsubSharedRaf = null;
      }
    };

    const renderFrame = (now: number) => {
      if (document.hidden || !isOnscreen) {
        stopLoop();
        return;
      }

      const frameStart = performance.now();
      const rawDt = now - lastFrameTime;
      lastFrameTime = now;
      const effectiveDt = rawDt > 0 && rawDt < 500 ? rawDt : 16.67;

      renderWeave(now, effectiveDt, false);

      const workMs = performance.now() - frameStart;

      if (firstFrameDrawn && rawDt > 0 && rawDt < 500) {
        const activeCount = Math.round(threads.length * densityScale);
        weavePerf.recordFrame(rawDt, {
          dpr: nativeDpr,
          density: densityScale,
          instanceCount: activeCount * pointCount,
          activeState: getDominantState(),
          scrollVelocity: smoothScrollVel,
        });

        if (now - mountTimeMs > WATCHDOG_BOOT_GRACE_MS) {
          accumDt += Math.min(rawDt, 45);
          accumWork += workMs;
          sampleCount += 1;
          if (sampleCount >= 45) {
            const avgDt = accumDt / sampleCount;
            const avgWork = accumWork / sampleCount;
            if (
              avgDt > WATCHDOG_FRAME_BUDGET_MS &&
              avgWork > WATCHDOG_WORK_BUDGET_MS
            ) {
              consecutiveSlowWindows += 1;
              if (consecutiveSlowWindows >= 2) {
                consecutiveSlowWindows = 0;
                if (pointCount > MIN_POINTS) {
                  pointCount = Math.max(MIN_POINTS, pointCount - 32);
                  container.setAttribute(
                    'data-weave-points',
                    String(pointCount)
                  );
                  weavePerf.recordWatchdog({
                    atMs: Math.round(now - mountTimeMs),
                    reason: `Points trim (work ${avgWork.toFixed(1)}ms)`,
                    fromDpr: nativeDpr,
                    toDpr: nativeDpr,
                    fromDensity: densityScale,
                    toDensity: densityScale,
                  });
                } else if (densityScale > MIN_THREAD_SCALE) {
                  const prevD = densityScale;
                  densityScale = Math.max(
                    MIN_THREAD_SCALE,
                    Number((densityScale - 0.15).toFixed(2))
                  );
                  weavePerf.recordWatchdog({
                    atMs: Math.round(now - mountTimeMs),
                    reason: `Thread trim (work ${avgWork.toFixed(1)}ms)`,
                    fromDpr: nativeDpr,
                    toDpr: nativeDpr,
                    fromDensity: prevD,
                    toDensity: densityScale,
                  });
                }
              }
            } else {
              consecutiveSlowWindows = 0;
            }
            accumDt = 0;
            accumWork = 0;
            sampleCount = 0;
          }
        }
      }
    };

    const startLoop = () => {
      if (unsubSharedRaf !== null || document.hidden || !isOnscreen) {
        return;
      }
      lastFrameTime = performance.now();
      prevScrollY = window.scrollY;
      unsubSharedRaf = subscribeRaf(renderFrame);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        rectsDirty = true;
        startLoop();
      }
    };

    attachWeavePerfDebugHandle();
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver === 'function') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isOnscreen = entry ? entry.isIntersecting : true;
          if (isOnscreen) {
            rectsDirty = true;
            startLoop();
          } else {
            stopLoop();
          }
        },
        { threshold: 0.01 }
      );
      intersectionObserver.observe(container);
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    window.addEventListener('click', handleClick, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('looma:weave-pulse', handleWeavePulse);
    window.addEventListener(
      'looma:hero-provider-pulse',
      handleHeroProviderPulse
    );
    window.addEventListener('looma:weave-scene-pulse', handleScenePulse);
    window.addEventListener('looma:weave-tighten', handleWeaveTighten);
    window.addEventListener('looma:weave-gravity', handleWeaveGravity);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    startLoop();

    return () => {
      stopLoop();
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      window.removeEventListener('click', handleClick);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', resize);
      window.removeEventListener('looma:weave-pulse', handleWeavePulse);
      window.removeEventListener(
        'looma:hero-provider-pulse',
        handleHeroProviderPulse
      );
      window.removeEventListener('looma:weave-scene-pulse', handleScenePulse);
      window.removeEventListener('looma:weave-tighten', handleWeaveTighten);
      window.removeEventListener('looma:weave-gravity', handleWeaveGravity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="weave-canvas-container"
      data-weave-ready={canvasReady ? 'true' : 'false'}
      data-weave-engine="canvas2d-silk"
      className="loom-studio-backdrop pointer-events-none fixed inset-0 z-0 h-[100dvh] w-screen overflow-hidden"
    >
      <canvas
        ref={canvasRef}
        data-testid="weave-canvas-2d"
        className={`h-full w-full transition-opacity duration-300 ${
          canvasReady ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
