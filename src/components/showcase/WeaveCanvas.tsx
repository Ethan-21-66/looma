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

// 7 weave states: hero (default drift) + route, compare, canvas, studio, control, converge (Final CTA payoff)
const ANCHOR_NAMES = [
  'route',
  'compare',
  'canvas',
  'studio',
  'control',
  'converge',
] as const;
const ANCHOR_COUNT = ANCHOR_NAMES.length;
const READABLE_MAX = 24;

const DESKTOP_THREADS = 38; // 36–44 continuous silk threads
const MOBILE_THREADS = 26;
const FULL_POINTS = 64; // Smooth C¹ midpoint quadratic spline (~14px knot spacing at 900px: razor-sharp 2× DPR, >=30 FPS at 4× throttle)
const MIN_POINTS = 48;
const MIN_THREAD_SCALE = 0.65;
const POINTER_RADIUS_PX = 220; // Smooth fluid interaction radius (fine pointer only)
const POINTER_MAX_BOW_PX = 32; // ~32px continuous Gaussian bow (zero kinks/elbows, zero touch reaction)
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
  isHeroConvergeLead: boolean; // Center lead thread that carries the unified "One loom" CTA convergence
  priority: number; // lower = kept first if density trims
}

interface ClickRipple {
  x: number;
  y: number;
  startTimeSec: number;
  strength: number;
}

interface HandoffPulse {
  startTimeSec: number;
  direction: 1 | -1;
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
  const leadIdx = Math.floor(count / 2);

  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const microShift = Math.sin(i * 2.37) * 0.0042;
    const xNorm = clamp(0.024 + t * 0.94 + microShift, 0.02, 0.968);
    const layer = i % 3 === 0 ? 1.0 : i % 3 === 1 ? 0.5 : 0.0;
    const isAccent = accentIndices.has(i);
    const isLockedEdge = i === count - 2;
    const isHeroConvergeLead = i === leadIdx;
    const phase = i * 0.42;
    const speedMul = 0.88 + 0.24 * Math.sin(i * 0.73 + 0.5);
    const priority =
      isAccent || isHeroConvergeLead ? 0 : i % 2 === 0 ? 1 : 2;

    threads.push({
      index: i,
      xNorm,
      layer,
      phase,
      speedMul,
      isAccent,
      isLockedEdge,
      isHeroConvergeLead,
      priority,
    });
  }

  return threads;
}

/**
 * Draws ONE continuous C¹-smooth midpoint quadratic silk spline through (xs, ys)[0..totalPoints-1].
 * Mathematically continuous and razor-sharp at native 2× DPR while cutting Skia rasterization work >2×.
 */
function traceSmoothSpline(
  ctx: CanvasRenderingContext2D,
  xs: Float32Array,
  ys: Float32Array,
  totalPoints: number,
  drawRatio = 1
) {
  if (drawRatio <= 0.002 || totalPoints < 2) return;
  const lastIdx = Math.max(
    1,
    Math.min(totalPoints - 1, Math.floor(clamp(drawRatio, 0, 1) * (totalPoints - 1)))
  );

  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);

  for (let i = 1; i < lastIdx; i++) {
    const midX = (xs[i] + xs[i + 1]) * 0.5;
    const midY = (ys[i] + ys[i + 1]) * 0.5;
    ctx.quadraticCurveTo(xs[i], ys[i], midX, midY);
  }
  ctx.lineTo(xs[lastIdx], ys[lastIdx]);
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

    // Cached vertical taper gradients for clean non-readable base threads (rebuilt only on height/theme change)
    let cachedGradH = -1;
    let cachedGradDark: boolean | null = null;
    const cachedEdgeGrads: CanvasGradient[] = [];
    const cachedCenterGrads: CanvasGradient[] = [];
    const EDGE_TIER_COUNT = 4;

    // Anchor geometry & smoothly cross-faded state weights (650–850ms damped interpolation)
    const targetAnchorRects = new Float32Array(ANCHOR_COUNT * 4);
    const smoothAnchorRects = new Float32Array(ANCHOR_COUNT * 4);
    const targetAnchorWeights = new Float32Array(ANCHOR_COUNT);
    const smoothAnchorWeights = new Float32Array(ANCHOR_COUNT);

    // Target Launch Live Workspace CTA button center for 7th state "Converge"
    let convergeTargetX = window.innerWidth * 0.74;
    let convergeTargetY = window.innerHeight * 0.62;
    let cachedFinalCtaBtn: HTMLElement | null = null;

    // Visible [data-readable] copy regions
    let visibleReadables: ReadableEllipse[] = [];

    let cachedAnchors: (HTMLElement | null)[] = [];
    let cachedReadables: HTMLElement[] = [];

    const refreshDomCache = () => {
      cachedAnchors = ANCHOR_NAMES.map((name) =>
        document.querySelector<HTMLElement>(`[data-weave-anchor="${name}"]`)
      );
      cachedFinalCtaBtn = document.querySelector<HTMLElement>(
        '[data-testid="final-launch-workspace"]'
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

    // Critically damped scroll progress & signed bidirectional scroll velocity (vy)
    let prevScrollY = window.scrollY;
    let smoothScrollProgress = 0;
    let smoothScrollVel = 0;
    let scrollVelDeriv = 0;
    let scrollVelPhase = 0;

    // Fluid spring-damped pointer follower (~520ms damped return, fine pointer only)
    let pointerActive = false;
    let targetPtrX = -9999;
    let targetPtrY = -9999;
    let smoothPtrX = -9999;
    let smoothPtrY = -9999;
    let ptrVelX = 0;
    let ptrVelY = 0;
    let ptrInfluence = 0;
    let ptrInfDeriv = 0;

    // Click ripples + single quiet deck-handoff margin pulse (p crossing 0.5)
    const ripples: ClickRipple[] = [];
    let activeHandoffPulse: HandoffPulse | null = null;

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

      if (cachedAnchors.length < ANCHOR_COUNT) {
        refreshDomCache();
      }

      // 1. Measure Launch Live Workspace button coordinates for 7th state "Converge"
      if (!cachedFinalCtaBtn || !cachedFinalCtaBtn.isConnected) {
        cachedFinalCtaBtn = document.querySelector<HTMLElement>(
          '[data-testid="final-launch-workspace"]'
        );
      }
      if (cachedFinalCtaBtn) {
        const br = cachedFinalCtaBtn.getBoundingClientRect();
        convergeTargetX = br.left + br.width * 0.5;
        convergeTargetY = br.top + br.height * 0.5;
      }

      // 2. Measure 6 scroll-state section anchors (route, compare, canvas, studio, control, converge)
      const docH = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        vh
      );
      const distFromBottom = Math.max(0, docH - vh - window.scrollY);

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

        if (ANCHOR_NAMES[i] === 'converge') {
          // 7th state "Converge" ramps smoothly as Final CTA band enters lower viewport & reaches 1 near bottom
          const visibleRatio = clamp((vh * 1.05 - rect.top) / (vh * 0.58), 0, 1);
          const bottomBoost = clamp(1 - distFromBottom / 260, 0, 1);
          const rawC = Math.max(visibleRatio, bottomBoost);
          targetAnchorWeights[i] = rawC * rawC * (3 - 2 * rawC);
        } else {
          const centerNorm = ((rect.top + rect.bottom) * 0.5) / vh;
          const distFromMid = Math.abs(centerNorm - 0.5);
          const rawW = clamp(1 - distFromMid / 0.66, 0, 1);
          targetAnchorWeights[i] = rawW * rawW * (3 - 2 * rawW);
        }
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
          rx: Math.max(165, r.width * 0.86 + 82),
          ry: Math.max(88, r.height * 1.12 + 56),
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
        scrollVelPhase += smoothScrollVel * dtSec * 3.1;

        // 650–850ms damped cross-fade between the 6 scroll states (symmetric DOWN & UP)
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

        // Critically damped ~520ms pointer influence & position spring (omega = 8.2 -> 95% settle ~520ms)
        const targetInf = pointerActive ? 1 : 0;
        const pOmega = 8.2;
        const pf = 1 + 2 * dtSec * pOmega;
        const poo = pOmega * pOmega;
        const phoo = dtSec * poo;
        const phhoo = dtSec * phoo;
        const pDetInv = 1 / (pf + phhoo);
        const nextInf =
          (pf * ptrInfluence + dtSec * ptrInfDeriv + phhoo * targetInf) *
          pDetInv;
        const nextInfDeriv =
          (ptrInfDeriv + phoo * (targetInf - ptrInfluence)) * pDetInv;
        ptrInfluence = nextInf < 0.001 && !pointerActive ? 0 : clamp(nextInf, 0, 1);
        ptrInfDeriv = Math.abs(nextInfDeriv) < 0.0005 ? 0 : nextInfDeriv;

        if (pointerActive) {
          if (smoothPtrX < -1000) {
            smoothPtrX = targetPtrX;
            smoothPtrY = targetPtrY;
            ptrVelX = 0;
            ptrVelY = 0;
          } else {
            const cOmega = 14.5;
            const cf = 1 + 2 * dtSec * cOmega;
            const coo = cOmega * cOmega;
            const choo = dtSec * coo;
            const chhoo = dtSec * choo;
            const cDetInv = 1 / (cf + chhoo);
            const nx =
              (cf * smoothPtrX + dtSec * ptrVelX + chhoo * targetPtrX) *
              cDetInv;
            const vx = (ptrVelX + choo * (targetPtrX - smoothPtrX)) * cDetInv;
            const ny =
              (cf * smoothPtrY + dtSec * ptrVelY + chhoo * targetPtrY) *
              cDetInv;
            const vy = (ptrVelY + choo * (targetPtrY - smoothPtrY)) * cDetInv;
            smoothPtrX = nx;
            smoothPtrY = ny;
            ptrVelX = vx;
            ptrVelY = vy;
          }
        }

        for (let r = ripples.length - 1; r >= 0; r--) {
          if (elapsedTimeSec - ripples[r].startTimeSec > 1.45) {
            ripples.splice(r, 1);
          }
        }
        if (
          activeHandoffPulse &&
          elapsedTimeSec - activeHandoffPulse.startTimeSec > 0.78
        ) {
          activeHandoffPulse = null;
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

      // Render full silk threads immediately on frame 0 (00:00 clean first paint, zero delayed draw-in flash)
      const drawDownRatio = 1;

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

      // Symmetric full-width framing across both left and right edges (right rail removed)
      const maxX = w - 8;

      const wRoute = smoothAnchorWeights[0];
      const wCompare = smoothAnchorWeights[1];
      const wCanvas = smoothAnchorWeights[2];
      const wStudio = smoothAnchorWeights[3];
      const wControl = smoothAnchorWeights[4];
      const wConverge = smoothAnchorWeights[5];

      ctx.setTransform(nativeDpr, 0, 0, nativeDpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, w, h);

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Light theme (Warm Paper): clearly visible outer-margin threads (0.22 base, 0.38 strong, #D43A1A accents)
      // while keeping center [data-readable] zone strictly <= 6%
      const baseRgb = isDark ? '232, 228, 218' : '38, 34, 30';
      const accentRgb = isDark ? '255, 86, 48' : '212, 58, 26';
      const baseAlphaInner = isDark ? 0.16 : 0.22;
      const baseAlphaEdge = isDark ? 0.34 : 0.38;
      const accentBaseAlpha = isDark ? 0.42 : 0.50;

      // Analytical legibility feathering (zero destination-out full-screen pixel fills -> 60 FPS at native 2× DPR):
      // Keeps center behind copy strictly <= 6% and [data-readable] copy <= 3.5–4%
      const maskCx = w * 0.5;
      const maskCy = h * 0.48;
      const maskRxInv = 1 / Math.max(280, w * 0.46);
      const maskRyInv = 1 / Math.max(280, h * 0.60);
      const readableCount = visibleReadables.length;

      const sampleLegibilityFactor = (xVal: number, yVal: number): number => {
        const dxC = (xVal - maskCx) * maskRxInv;
        const dyC = (yVal - maskCy) * maskRyInv;
        const r2C = dxC * dxC + dyC * dyC;
        const centerFloor = isDark ? 0.06 : 0.055;
        let factor =
          r2C >= 1
            ? 1
            : centerFloor + (1 - centerFloor) * smoothstep(0.0, 1.0, r2C);

        for (let ri = 0; ri < readableCount; ri++) {
          const reg = visibleReadables[ri];
          const dxR = (xVal - reg.cx) / reg.rx;
          if (dxR <= -1 || dxR >= 1) continue;
          const dyR = (yVal - reg.cy) / reg.ry;
          if (dyR <= -1 || dyR >= 1) continue;
          const d2 = dxR * dxR + dyR * dyR;
          if (d2 < 1) {
            const r = Math.sqrt(d2);
            const rf =
              r <= 0.64 ? 0.035 : 0.035 + 0.965 * smoothstep(0.64, 1.0, r);
            if (rf < factor) factor = rf;
          }
        }
        return factor;
      };

      const activeThreads = getActiveThreadList();
      const yPad = 14;
      const ptrRadiusSq = POINTER_RADIUS_PX * POINTER_RADIUS_PX;
      const checkPtrGlobal =
        finePointer && !staticComposed && ptrInfluence > 0.01 && smoothPtrX > -1000;
      const ptrNormY = clamp(smoothPtrY / Math.max(1, h), 0, 1);

      // Rebuild cached outer-margin & center-masked tier gradients only when viewport height or theme changes
      if (cachedGradH !== h || cachedGradDark !== isDark) {
        cachedGradH = h;
        cachedGradDark = isDark;
        cachedEdgeGrads.length = 0;
        cachedCenterGrads.length = 0;
        for (let tier = 0; tier < EDGE_TIER_COUNT; tier++) {
          const ew = (tier + 0.5) / EDGE_TIER_COUNT;
          const a = clamp(
            baseAlphaInner + (baseAlphaEdge - baseAlphaInner) * ew,
            0.1,
            0.52
          );
          const g = ctx.createLinearGradient(0, 0, 0, h);
          g.addColorStop(0, `rgba(${baseRgb}, ${(a * 0.35).toFixed(3)})`);
          g.addColorStop(0.14, `rgba(${baseRgb}, ${a.toFixed(3)})`);
          g.addColorStop(0.86, `rgba(${baseRgb}, ${a.toFixed(3)})`);
          g.addColorStop(1, `rgba(${baseRgb}, ${(a * 0.35).toFixed(3)})`);
          cachedEdgeGrads.push(g);

          const cg = ctx.createLinearGradient(0, 0, 0, h);
          const midA = a * (0.07 + 0.36 * ew);
          cg.addColorStop(0, `rgba(${baseRgb}, ${(a * 0.22).toFixed(3)})`);
          cg.addColorStop(0.22, `rgba(${baseRgb}, ${(midA * 0.72).toFixed(3)})`);
          cg.addColorStop(0.5, `rgba(${baseRgb}, ${(midA * 0.42).toFixed(3)})`);
          cg.addColorStop(0.78, `rgba(${baseRgb}, ${(midA * 0.72).toFixed(3)})`);
          cg.addColorStop(1, `rgba(${baseRgb}, ${(a * 0.22).toFixed(3)})`);
          cachedCenterGrads.push(cg);
        }
      }

      // Rank the 3 nearest threads horizontally to the pointer for warm vermilion sheen + +0.28 luminance boost
      let nearestIdx0 = -1;
      let nearestIdx1 = -1;
      let nearestIdx2 = -1;
      if (checkPtrGlobal) {
        let d0 = Infinity;
        let d1 = Infinity;
        let d2 = Infinity;
        for (let k = 0; k < activeThreads.length; k++) {
          const approxX = activeThreads[k].xNorm * maxX;
          const dx = Math.abs(approxX - smoothPtrX);
          if (dx > POINTER_RADIUS_PX * 1.15) continue;
          if (dx < d0) {
            d2 = d1;
            nearestIdx2 = nearestIdx1;
            d1 = d0;
            nearestIdx1 = nearestIdx0;
            d0 = dx;
            nearestIdx0 = k;
          } else if (dx < d1) {
            d2 = d1;
            nearestIdx2 = nearestIdx1;
            d1 = dx;
            nearestIdx1 = k;
          } else if (dx < d2) {
            d2 = dx;
            nearestIdx2 = k;
          }
        }
      }

      // Compute single quiet handoff margin pulse (crossing margins when deck handoff p crosses 0.5)
      let handoffPulseNorm = -1;
      let handoffPulseStrength = 0;
      if (activeHandoffPulse && !staticComposed) {
        const age = elapsedTimeSec - activeHandoffPulse.startTimeSec;
        if (age >= 0 && age <= 0.74) {
          const p = age / 0.74;
          const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          handoffPulseNorm =
            activeHandoffPulse.direction > 0 ? 1 - eased : eased;
          handoffPulseStrength = Math.sin(p * Math.PI);
        }
      }

      const convergeEndY = clamp(convergeTargetY, h * 0.24, h * 0.92);
      const convergeEndNorm = clamp(convergeEndY / Math.max(1, h), 0.24, 0.92);

      for (let ti = 0; ti < activeThreads.length; ti++) {
        const th = activeThreads[ti];
        const lineNorm = th.xNorm;
        const distFromCenter = Math.abs(lineNorm - 0.5);
        const edgeWeight = smoothstep(0.18, 0.46, distFromCenter);
        const driftScale = (0.72 + th.layer * 0.52) * th.speedMul;
        const marginBoost = 0.62 + 0.68 * edgeWeight;

        let minPtrDistSq = Infinity;
        const checkPtr = checkPtrGlobal;
        const isNearestSheenThread =
          checkPtr &&
          (ti === nearestIdx0 || ti === nearestIdx1 || ti === nearestIdx2);

        const startY = -yPad;
        const threadEndY =
          wConverge > 0.01
            ? (h + yPad) * (1 - wConverge) + convergeEndY * wConverge
            : h + yPad;
        const threadSpan = Math.max(40, threadEndY - startY);
        const velTension = 1 + Math.abs(smoothScrollVel) * 0.28;

        for (let pi = 0; pi < nPts; pi++) {
          const yNorm = pi / (nPts - 1);
          const yPx = startY + yNorm * threadSpan;
          const screenYNorm = clamp(yPx / Math.max(1, h), 0, 1);

          const w1 =
            Math.sin(
              screenYNorm * 2.4 -
                tSec * 0.52 * driftScale +
                smoothScrollProgress * 4.4 +
                scrollVelPhase +
                smoothScrollVel * 0.85 +
                th.phase +
                smoothScenePhase * 0.6
            ) *
            11.5 *
            velTension;
          const w2 =
            Math.cos(
              screenYNorm * 1.25 +
                tSec * 0.183 * driftScale -
                smoothScrollProgress * 1.8 -
                scrollVelPhase * 0.55 +
                th.phase * 0.55
            ) *
            6.2 *
            velTension;
          const w3 =
            Math.sin(
              screenYNorm * 0.78 + tSec * 0.091 * driftScale + lineNorm * 5.2
            ) * 3.1;

          const fabricOffsetPx =
            (w1 + w2 + w3) *
            marginBoost *
            (1 - wControl * 0.94) *
            (1 - wConverge * 0.88);

          let xPx = lineNorm * maxX + fabricOffsetPx;

          // Smooth trailing scroll-velocity silk stretch
          const velBell = Math.sin(screenYNorm * Math.PI);
          xPx +=
            smoothScrollVel *
            velBell *
            16 *
            (0.5 + th.layer * 0.65) *
            (1 - wControl * 0.72) *
            (1 - wConverge * 0.85);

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

          // 07/CTA · CONVERGE (7th weave state): all threads gather smoothly into ONE unified thread
          // ending directly at "Launch Live Workspace" ("One loom" signature payoff)
          if (wConverge > 0.004) {
            const gatherCurve = smoothstep(0.06, 0.92, yNorm);
            const softEase = gatherCurve * gatherCurve * (3 - 2 * gatherCurve);
            const targetPx = xPx + (convergeTargetX - xPx) * softEase;
            xPx += (targetPx - xPx) * wConverge;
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

          // Fine-pointer spring-damped Gaussian bowing (32–42px wide fluid bow, ~220px radius, zero kinks)
          if (checkPtr) {
            const dx = xPx - smoothPtrX;
            const dy = yPx - smoothPtrY;
            const dSq = dx * dx + dy * dy;
            if (dSq < minPtrDistSq) minPtrDistSq = dSq;
            if (dSq < ptrRadiusSq * 3.6) {
              const gauss = Math.exp(-dSq / (ptrRadiusSq * 0.82));
              const sign = dx === 0 ? 1 : Math.tanh(dx / 52);
              xPx +=
                sign *
                gauss *
                POINTER_MAX_BOW_PX *
                ptrInfluence *
                (0.84 + th.layer * 0.24);
            }
          }

          // Click damped vertical ripple travelling smoothly along nearby threads
          if (!staticComposed && ripples.length > 0) {
            for (let r = 0; r < ripples.length; r++) {
              const rip = ripples[r];
              const age = tSec - rip.startTimeSec;
              if (age < 0 || age > 1.45) continue;
              const rx = xPx - rip.x;
              const ry = Math.abs(yPx - rip.y);
              const waveFront = age * 520;
              const band = ry - waveFront;
              const env =
                Math.exp(-(band * band) / (76 * 76)) *
                Math.exp(-age * 2.3) *
                Math.exp(-(rx * rx) / (230 * 230));
              if (env > 0.003) {
                const sign = rx === 0 ? 1 : Math.tanh(rx / 36);
                xPx +=
                  sign *
                  Math.sin(band * 0.06) *
                  env *
                  20 *
                  rip.strength;
              }
            }
          }

          if (xPx > maxX) {
            xPx = maxX;
          }

          xs[pi] = xPx;
          ys[pi] = yPx;
        }

        const ptrProx =
          checkPtr && minPtrDistSq < ptrRadiusSq * 1.4
            ? Math.exp(-minPtrDistSq / (ptrRadiusSq * 0.55)) * ptrInfluence
            : 0;

        const hasHandoffMarginPulse =
          handoffPulseStrength > 0.01 && th.isAccent && edgeWeight > 0.55;
        const isConvergeLeadActive = th.isHeroConvergeLead && wConverge > 0.12;
        ctx.lineWidth =
          isConvergeLeadActive
            ? 1.5
            : hasHandoffMarginPulse
              ? 1.4
              : th.isAccent || (th.isLockedEdge && wControl > 0.4)
                ? 1.15
                : 1;

        const sampleXAtU = (u: number) =>
          xs[Math.min(nPts - 1, Math.round(u * (nPts - 1)))];

        // When converging into a single thread at CTA, gently thin non-lead threads near the join point
        // so the merged bundle reads as ONE crisp luminous thread instead of a thick clump
        const convergeThin = (u: number) => {
          if (wConverge <= 0.01 || th.isHeroConvergeLead) return 1;
          return 1 - wConverge * 0.72 * smoothstep(0.52, 0.98, u);
        };

        if (isConvergeLeadActive) {
          // Unified "One loom" lead thread drawing cleanly into "Launch Live Workspace"
          const grad = ctx.createLinearGradient(0, 0, 0, threadEndY);
          const stops = 14;
          for (let s = 0; s <= stops; s++) {
            const u = s / stops;
            const endTaper = smoothstep(0.0, 0.14, u);
            const leg = sampleLegibilityFactor(sampleXAtU(u), u * threadEndY);
            const convergeGlow = smoothstep(0.42, 0.96, u) * wConverge;
            // Allow the unified vermilion thread to remain crisp right as it reaches the CTA button
            const finalLeg = Math.max(leg, convergeGlow * 0.85);
            const a = clamp(
              endTaper * finalLeg * (accentBaseAlpha * 0.75 + convergeGlow * 0.52),
              0,
              0.92
            );
            grad.addColorStop(
              u,
              `rgba(${convergeGlow > 0.25 ? accentRgb : baseRgb}, ${a.toFixed(3)})`
            );
          }
          ctx.strokeStyle = grad;
        } else if (hasHandoffMarginPulse) {
          // Single quiet vermilion pulse crossing the weave margins at deck handoff (p = 0.5)
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          const sigmaSq2 = 2 * 0.08 * 0.08;
          const stops = 14;
          for (let s = 0; s <= stops; s++) {
            const u = s / stops;
            const d = u - handoffPulseNorm;
            const g = Math.exp(-(d * d) / sigmaSq2) * handoffPulseStrength;
            const endTaper =
              smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.88, u);
            const leg = sampleLegibilityFactor(sampleXAtU(u), u * h);
            const a = clamp(
              (accentBaseAlpha + g * 0.52) * endTaper * leg * convergeThin(u),
              0,
              0.92
            );
            grad.addColorStop(
              u,
              `rgba(${leg < 0.18 ? baseRgb : accentRgb}, ${a.toFixed(3)})`
            );
          }
          ctx.strokeStyle = grad;
        } else if (th.isAccent || (th.isLockedEdge && wControl > 0.35)) {
          // Signal Vermilion accent thread: tapered ends + smooth Gaussian arc-length brightness band
          const grad = ctx.createLinearGradient(0, 0, 0, threadEndY);
          const pulseSpeed = 0.14 + (th.index % 3) * 0.03;
          const pulseY = ((tSec * pulseSpeed + th.phase * 0.23) % 1 + 1) % 1;
          const sigmaSq2 = 2 * 0.088 * 0.088;
          const sceneY = 1 - scenePulseValue;
          const lockedMul = th.isLockedEdge ? wControl * 0.35 : 0;

          const stops = 14;
          for (let s = 0; s <= stops; s++) {
            const u = s / stops;
            const endTaper =
              smoothstep(0.0, 0.14, u) *
              (wConverge > 0.2
                ? smoothstep(1.0, 0.92, u)
                : smoothstep(1.0, 0.86, u));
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

            const leg = sampleLegibilityFactor(sampleXAtU(u), u * threadEndY);
            const a =
              endTaper *
              leg *
              convergeThin(u) *
              clamp(
                accentBaseAlpha +
                  lockedMul +
                  gaussPulse * 0.44 +
                  sceneGauss * 0.42 +
                  ptrProx * 0.26,
                0,
                0.92
              );
            // Suppress vermilion behind readable typography
            const rgb = leg < 0.18 ? baseRgb : accentRgb;
            grad.addColorStop(u, `rgba(${rgb}, ${a.toFixed(3)})`);
          }
          ctx.strokeStyle = grad;
        } else if (isNearestSheenThread && ptrProx > 0.04) {
          // 2–3 nearest threads under cursor: crisp local alpha boost + warm vermilion sheen along bow
          const baseA = clamp(
            baseAlphaInner +
              (baseAlphaEdge - baseAlphaInner) * edgeWeight +
              (th.layer - 0.5) * 0.04,
            0.1,
            0.62
          );
          const grad = ctx.createLinearGradient(0, 0, 0, threadEndY);
          const stops = 14;
          const sheenSigmaSq2 = 2 * 0.135 * 0.135;
          for (let s = 0; s <= stops; s++) {
            const u = s / stops;
            const endTaper =
              smoothstep(0.0, 0.12, u) * smoothstep(1.0, 0.88, u);
            const dy = u - ptrNormY;
            const localBell = Math.exp(-(dy * dy) / sheenSigmaSq2) * ptrProx;
            const leg = sampleLegibilityFactor(sampleXAtU(u), u * threadEndY);
            const localAlpha = clamp(
              (baseA + localBell * 0.26) * endTaper * leg * convergeThin(u),
              0,
              0.84
            );
            if (localBell > 0.14 && leg > 0.25) {
              grad.addColorStop(
                u,
                `rgba(${accentRgb}, ${localAlpha.toFixed(3)})`
              );
            } else {
              grad.addColorStop(
                u,
                `rgba(${baseRgb}, ${localAlpha.toFixed(3)})`
              );
            }
          }
          ctx.strokeStyle = grad;
        } else {
          // Base silk thread: fast cached gradient for outer-margin threads outside readable ellipses,
          // analytical 8-stop gradient only for threads intersecting center mask / [data-readable] / Converge
          const midX = xs[nPts >> 1];
          const inCenterMaskX = Math.abs(midX - maskCx) * maskRxInv < 0.98;
          let hitsReadableX = false;
          for (let ri = 0; ri < readableCount; ri++) {
            const reg = visibleReadables[ri];
            if (Math.abs(midX - reg.cx) < reg.rx) {
              hitsReadableX = true;
              break;
            }
          }

          if (
            !hitsReadableX &&
            wConverge <= 0.02 &&
            ptrProx < 0.02
          ) {
            const tier = Math.min(
              EDGE_TIER_COUNT - 1,
              Math.floor(edgeWeight * EDGE_TIER_COUNT)
            );
            ctx.strokeStyle = inCenterMaskX
              ? cachedCenterGrads[tier]
              : cachedEdgeGrads[tier];
          } else {
            const threadAlpha = clamp(
              baseAlphaInner +
                (baseAlphaEdge - baseAlphaInner) * edgeWeight +
                (th.layer - 0.5) * 0.04 +
                ptrProx * 0.24,
              0.1,
              0.66
            );

            const grad = ctx.createLinearGradient(0, 0, 0, threadEndY);
            const stops = 8;
            for (let s = 0; s <= stops; s++) {
              const u = s / stops;
              const endTaper =
                s === 0 || s === stops
                  ? 0.32
                  : smoothstep(0.0, 0.14, u) * smoothstep(1.0, 0.86, u);
              const leg = sampleLegibilityFactor(sampleXAtU(u), u * threadEndY);
              const a = threadAlpha * endTaper * leg * convergeThin(u);
              grad.addColorStop(u, `rgba(${baseRgb}, ${a.toFixed(3)})`);
            }
            ctx.strokeStyle = grad;
          }
        }

        traceSmoothSpline(ctx, xs, ys, nPts, drawDownRatio);
      }

      // Draw a quiet 3px vermilion terminal node when fully converged at "Launch Live Workspace"
      if (wConverge > 0.35 && convergeEndNorm > 0.1) {
        const dotAlpha = clamp((wConverge - 0.35) / 0.65, 0, 0.72);
        ctx.fillStyle = `rgba(${accentRgb}, ${dotAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(convergeTargetX, convergeEndY, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      container.setAttribute('data-weave-state', getDominantState());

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

    const handleHandoffPulse = (event: Event) => {
      if (!isOnscreen) return;
      const custom = event as CustomEvent<{ direction?: 1 | -1 }>;
      activeHandoffPulse = {
        startTimeSec: elapsedTimeSec,
        direction: custom.detail?.direction === -1 ? -1 : 1,
      };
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

    const resizeObserver = new ResizeObserver((entries) => {
      for (let i = 0; i < entries.length; i++) {
        if (entries[i]?.target === container) {
          resize();
          return;
        }
      }
      rectsDirty = true;
    });
    resizeObserver.observe(container);
    for (const readableEl of cachedReadables) {
      resizeObserver.observe(readableEl);
    }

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
    window.addEventListener('looma:weave-handoff-pulse', handleHandoffPulse);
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
        'looma:weave-handoff-pulse',
        handleHandoffPulse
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
