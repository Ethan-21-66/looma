'use client';

import { useEffect, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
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
const DESKTOP_THREADS = 38; // 32–44 continuous silk threads
const MOBILE_THREADS = 26;
const FULL_POINTS = 160; // ~140–200 spline points per thread
const MIN_POINTS = 96;
const MIN_THREAD_SCALE = 0.65;
const POINTER_RADIUS_PX = 180;
const POINTER_MAX_BOW_PX = 15; // ~14–16px smooth Gaussian bow
const RECT_MEASURE_THROTTLE_MS = 48;
const WATCHDOG_BOOT_GRACE_MS = 1600;
const WATCHDOG_FRAME_BUDGET_MS = 20;
const WATCHDOG_WORK_BUDGET_MS = 11;

interface ThreadConfig {
  index: number;
  xNorm: number; // [0.025 .. 0.975]
  layer: number; // 0 far, 0.5 mid, 1 near
  phase: number;
  speedMul: number;
  isAccent: boolean;
  isLockedEdge: boolean;
  priority: number; // lower = kept first if density trims
}

interface ClickRipple {
  x: number;
  y: number;
  startTimeSec: number;
  strength: number;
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

  // Choose 4 well-spaced Signal Vermilion accent threads in outer/mid-outer margins on desktop (2 on mobile)
  const accentIndices = isMobile
    ? new Set([1, count - 2])
    : new Set([1, 4, count - 5, count - 2]);

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    // Slight deterministic organic spacing so threads read as hand-tensioned silk rather than a rigid barcode
    const microShift = Math.sin(i * 2.37) * 0.0045;
    const xNorm = clamp(0.024 + t * 0.952 + microShift, 0.02, 0.98);
    const layer = i % 3 === 0 ? 1.0 : i % 3 === 1 ? 0.5 : 0.0;
    const isAccent = accentIndices.has(i);
    const isLockedEdge = i === count - 2;
    // Coherent neighboring phase so fabric ripples together as a unified woven plane
    const phase = i * 0.42;
    const speedMul = 0.88 + 0.24 * Math.sin(i * 0.73 + 0.5);
    const priority = isAccent ? 0 : i % 2 === 0 ? 1 : 2;

    threads.push({
      index: i,
      xNorm,
      layer,
      phase,
      speedMul,
      isAccent,
      isLockedEdge,
      priority,
    });
  }

  return threads;
}

/**
 * Draws ONE continuous Catmull-Rom -> cubic Bezier silk spline through (xs, ys)[0..pointCount-1].
 * Zero independent segments, zero stair-stepping, 1 CSS-px continuous stroke at native 2x DPR.
 */
function traceSmoothSpline(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  n: number
) {
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 0; i < n - 1; i++) {
    const p0 = i > 0 ? i - 1 : i;
    const p1 = i;
    const p2 = i + 1;
    const p3 = i + 2 < n ? i + 2 : i + 1;

    const cp1x = xs[p1] + (xs[p2] - xs[p0]) / 6;
    const cp1y = ys[p1] + (ys[p2] - ys[p0]) / 6;
    const cp2x = xs[p2] - (xs[p3] - xs[p1]) / 6;
    const cp2y = ys[p2] - (ys[p3] - ys[p1]) / 6;

    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, xs[p2], ys[p2]);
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

    let cachedAnchors: (HTMLElement | null)[] = [];
    const refreshAnchorCache = () => {
      cachedAnchors = ANCHOR_NAMES.map((name) =>
        document.querySelector<HTMLElement>(`[data-weave-anchor="${name}"]`)
      );
    };
    refreshAnchorCache();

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

    // Click ripples (max 4 concurrent)
    const ripples: ClickRipple[] = [];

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
      const keepCount = Math.max(12, Math.round(threads.length * densityScale));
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

      if (cachedAnchors.length < ANCHOR_COUNT) {
        refreshAnchorCache();
      }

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

        // Scroll progress & critically damped velocity (omega = 9.0, zeta = 1.0)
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

        // 650–850ms smooth damped cross-fade between the 6 scroll states (tau = 0.25s -> 95% in 750ms)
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

        // Spring-damped pointer smoothing (zero kinks or elbows)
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

        // Prune completed click ripples (> 1.4s)
        for (let r = ripples.length - 1; r >= 0; r--) {
          if (elapsedTimeSec - ripples[r].startTimeSec > 1.45) {
            ripples.splice(r, 1);
          }
        }

        // Section 07 scene-change pulse
        smoothScenePhase +=
          (targetScenePhase - smoothScenePhase) * (1 - Math.exp(-dtSec / 0.28));
        const pulseElapsed = elapsedTimeSec - scenePulseStartSec;
        if (pulseElapsed >= 0 && pulseElapsed < 0.85) {
          const pNorm = pulseElapsed / 0.85;
          scenePulseValue = Math.pow(1 - pNorm, 2.2);
        }

        // Optional Zero-Gravity release
        smoothGravity +=
          (targetGravity - smoothGravity) * (1 - Math.exp(-dtSec / 0.16));
        if (Math.abs(targetGravity - smoothGravity) < 0.002) {
          smoothGravity = targetGravity;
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

      const wRoute = smoothAnchorWeights[0];
      const wCompare = smoothAnchorWeights[1];
      const wCanvas = smoothAnchorWeights[2];
      const wStudio = smoothAnchorWeights[3];
      const wControl = smoothAnchorWeights[4];

      // Reset transform to exact native DPR coordinate space (1 unit = 1 CSS px)
      ctx.setTransform(nativeDpr, 0, 0, nativeDpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Theme-calibrated thread inks (normal alpha blending ONLY — zero additive/lighter wash-out!)
      // Dark: warm stone-ivory rgba(232, 228, 218, 0.16..0.30), vermilion #FF5630
      // Light: warm espresso-ink rgba(38, 34, 30, 0.18..0.34), vermilion #D43A1A
      const baseRgb = isDark ? '232, 228, 218' : '38, 34, 30';
      const accentRgb = isDark ? '255, 86, 48' : '212, 58, 26';
      const baseAlphaInner = isDark ? 0.16 : 0.18;
      const baseAlphaEdge = isDark ? 0.30 : 0.34;
      const accentBaseAlpha = isDark ? 0.38 : 0.44;

      const activeThreads = getActiveThreadList();
      const yPad = 14;
      const ySpan = h + yPad * 2;
      const ptrRadiusSq = POINTER_RADIUS_PX * POINTER_RADIUS_PX;

      for (let ti = 0; ti < activeThreads.length; ti++) {
        const th = activeThreads[ti];
        const lineNorm = th.xNorm;
        const distFromCenter = Math.abs(lineNorm - 0.5);
        const edgeWeight = smoothstep(0.18, 0.46, distFromCenter);
        const driftScale = (0.72 + th.layer * 0.52) * th.speedMul;
        const marginBoost = 0.62 + 0.68 * edgeWeight;

        // Track closest proximity to pointer along this spline for subtle cursor brightening
        let minPtrDistSq = Infinity;
        const checkPtr = finePointer && !staticComposed && ptrInfluence > 0.01;

        for (let pi = 0; pi < nPts; pi++) {
          const yNorm = pi / (nPts - 1);
          const yPx = -yPad + yNorm * ySpan;

          // Coherent fabric drift: 3 low-frequency waves with neighboring phase correlation
          const w1 =
            Math.sin(
              yNorm * 2.4 -
                tSec * 0.52 * driftScale +
                smoothScrollProgress * 4.4 +
                th.phase +
                smoothScenePhase * 0.6
            ) * 11.5;
          const w2 =
            Math.cos(
              yNorm * 1.25 +
                tSec * 0.183 * driftScale -
                smoothScrollProgress * 1.8 +
                th.phase * 0.55
            ) * 6.2;
          const w3 =
            Math.sin(
              yNorm * 0.78 + tSec * 0.091 * driftScale + lineNorm * 5.2
            ) * 3.1;

          const fabricOffsetPx =
            (w1 + w2 + w3) * marginBoost * (1 - wControl * 0.94);

          // Start from base tensioned anchor in CSS px
          let xPx = lineNorm * w + fabricOffsetPx;

          // Smooth trailing scroll-velocity silk stretch
          const velBell = Math.sin(yNorm * Math.PI);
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
            const dy = (yNorm - cardCy) / 0.30;
            const yBell = Math.exp(-(dy * dy));
            const targetPx =
              (lineNorm + (nodeNormX - lineNorm) * yBell * 0.66) * w +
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
            const marginR = Math.min(0.945, cr + (1 - cr) * 0.48);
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
              (bundleNorm + localSpread) * w + fabricOffsetPx * 0.30;
            xPx += (targetPx - xPx) * wCompare;
          }

          // 04 · CANVAS: sweep cleanly around the Canvas card rect, outlining an architectural plane
          if (wCanvas > 0.004) {
            const nl = smoothAnchorRects[8];
            const nt = smoothAnchorRects[9];
            const nr = smoothAnchorRects[10];
            const nb = smoothAnchorRects[11];
            const padX = 0.024;
            const padY = 0.04;
            const inY =
              smoothstep(nt - padY, nt + 0.02, yNorm) *
              (1 - smoothstep(nb - 0.02, nb + padY, yNorm));
            const cx = (nl + nr) * 0.5;
            const halfW = Math.max(0.14, (nr - nl) * 0.5 + padX);
            const rel = lineNorm - cx;
            let targetNorm = lineNorm;
            if (Math.abs(rel) < halfW * 1.32) {
              const side = rel < 0 ? -1 : 1;
              const edgeHug = cx + side * (halfW + Math.abs(rel) * 0.14);
              targetNorm = lineNorm + (edgeHug - lineNorm) * inY * 0.92;
            }
            const targetPx = targetNorm * w + fabricOffsetPx * 0.24;
            xPx += (targetPx - xPx) * wCanvas;
          }

          // 05 · STUDIO: align outer film rails with subtle rhythmic sprocket cadence along Studio card
          if (wStudio > 0.004) {
            const sl = smoothAnchorRects[12];
            const st = smoothAnchorRects[13];
            const sr = smoothAnchorRects[14];
            const sb = smoothAnchorRects[15];
            const inY =
              smoothstep(st - 0.04, st + 0.02, yNorm) *
              (1 - smoothstep(sb - 0.02, sb + 0.04, yNorm));
            const railL = Math.max(0.04, sl - 0.026);
            const railR = Math.min(0.96, sr + 0.026);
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
              Math.sin(yNorm * Math.PI * 26 - smoothScrollProgress * 10) *
              2.6;
            const targetPx =
              snappedNorm * w + fabricOffsetPx * 0.22 + sprocketMicro;
            xPx += (targetPx - xPx) * wStudio;
          }

          // 06 · CONTROL: ordered vertical architectural lattice
          if (wControl > 0.004) {
            const targetPx = lineNorm * w;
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
              (Math.sin(yNorm * 3.4 + tSec * 0.92 + th.phase * 1.8) * 58 +
                Math.cos(yNorm * 1.9 - tSec * 0.6 + lineNorm * 8.4) * 28) *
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
              // Smoothly part/bow threads away from or gently around cursor with zero sharp inflection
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

          xs[pi] = xPx;
          ys[pi] = yPx;
        }

        const ptrProx =
          checkPtr && minPtrDistSq < ptrRadiusSq * 1.4
            ? Math.exp(-minPtrDistSq / (ptrRadiusSq * 0.55)) * ptrInfluence
            : 0;

        // 1 CSS-px continuous silk stroke (strictly 1px at native 2x DPR)
        ctx.lineWidth = th.isAccent || (th.isLockedEdge && wControl > 0.4) ? 1.15 : 1;

        if (th.isAccent || (th.isLockedEdge && wControl > 0.35)) {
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
          // Base silk thread: warm stone-ivory (Dark) or warm espresso-ink (Light) with smooth end taper
          const threadAlpha = clamp(
            baseAlphaInner +
              (baseAlphaEdge - baseAlphaInner) * edgeWeight +
              (th.layer - 0.5) * 0.04 +
              ptrProx * 0.24,
            0.08,
            0.62
          );

          // Subtle vertical gradient so top/bottom ends taper gracefully into the viewport
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          const edgeA = (threadAlpha * 0.35).toFixed(3);
          const bodyA = threadAlpha.toFixed(3);
          grad.addColorStop(0, `rgba(${baseRgb}, ${edgeA})`);
          grad.addColorStop(0.12, `rgba(${baseRgb}, ${bodyA})`);
          grad.addColorStop(0.88, `rgba(${baseRgb}, ${bodyA})`);
          grad.addColorStop(1, `rgba(${baseRgb}, ${edgeA})`);
          ctx.strokeStyle = grad;
        }

        traceSmoothSpline(ctx, xs, ys, nPts);
      }

      // Soft feathered radial center legibility mask (NO hard rectangular cutout box!)
      // Keeps center threads quiet (<= 8% behind readable copy) while margins & Hero perimeter stay crisp & alive.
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

        // Adaptive budget watchdog: trims point/thread count FIRST — NEVER drops DPR below native 2x!
        // Also ignores clean locked 30Hz Battery/Background VSync where actual workMs is tiny.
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
