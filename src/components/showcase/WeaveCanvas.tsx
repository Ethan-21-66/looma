'use client';

import { useEffect, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
import {
  attachWeavePerfDebugHandle,
  weavePerf,
} from '@/lib/showcase/weave-perf';

const TRAIL_CAPACITY = 24;
const ANCHOR_COUNT = 5; // route, compare, canvas, studio, control
const READABLE_CAPACITY = 8;
const WEFT_FADE_MS = 1200;
const SPRING_BACK_MS = 480; // Strictly < 600ms
const DISTURBANCE_RADIUS_CSS_PX = 180; // 160-200px physical CSS radius
const MAX_POINTER_BEND_CSS_PX = 6; // Damped <= 6px bend toward pointer
const CARD_LIVE_BUFFER_CSS_PX = 24; // No live vermilion thread within 24px of any card/container edge
const READABLE_PAD_CSS_PX = 28; // Clear outer margin around [data-readable] text columns
const MAX_DPR = 1.5;
const MIN_DPR = 1.0;
const MIN_DENSITY = 0.5;
const FPS_WATCHDOG_FRAME_MS = 20;
const WATCHDOG_BOOT_GRACE_MS = 1600;
const RECT_MEASURE_THROTTLE_MS = 48;

const ANCHOR_NAMES = ['route', 'compare', 'canvas', 'studio', 'control'] as const;

interface TrailPoint {
  x: number;
  y: number;
  time: number;
  velocity: number;
}

const VERTEX_SHADER = `#version 300 es
precision highp float;

in vec2 aQuadPos;
// Warp: x = lineNorm [0..1], y = segIndex, z = 0.0 (warp), w = segCount
// Weft: x = trailIndex [0..23], y = 0.0, z = 1.0 (dynamic weft), w = 1.0
in vec4 aInstance;
// x = depth [0.0 far, 0.5 mid, 1.0 near], y = isLiveVermilion (0 or 1), z = phase [0..1], w = isLockedThread (0 or 1)
in vec4 aMeta;

uniform vec2 uResolution;
uniform float uDpr;
uniform float uTime;
uniform float uScrollProgress; // [0..1] smoothed page scroll progress
uniform float uScrollVelocity; // [-1..1] critically damped signed scroll velocity
uniform float uScenePulse; // [0..1] single out-expo pulse on Section 07 scene change
uniform float uScenePhase; // cumulative subtle phase shift across Section 07 scenes
uniform vec4 uAnchorRects[${ANCHOR_COUNT}]; // left, top, right, bottom in UV [0..1]
uniform float uAnchorWeights[${ANCHOR_COUNT}]; // out-expo cross-faded [0..1] per section
uniform vec4 uTrail[${TRAIL_CAPACITY}]; // xy: uv, z: weftAgeNorm [0..1], w: velocity
uniform float uSpringAge[${TRAIL_CAPACITY}]; // [0..1] over 480ms
uniform float uTighten; // [0..1] 550ms launch weave-tightening transition
uniform float uZeroGravity; // [0..1] optional Release [G] unmoored thread ribbons

out float vHeat;
out float vIsWeft;
out float vWeftFade;
out float vDepth;
out float vLivePulse;
out float vStateHighlight;
out float vLockedBoost;
out float vStudioTick;
out vec2 vUv;
out vec2 vLocal;

void main() {
  float isWeft = aInstance.z;
  float depth = aMeta.x;
  float isLive = aMeta.y;
  float phase = aMeta.z;
  float isLocked = aMeta.w;

  if (isWeft > 0.5) {
    // Dynamic horizontal weft filament — appears ONLY on pointer / touch trail (~1.2s fade)
    int idx = int(aInstance.x + 0.5);
    vec4 tp = uTrail[idx];
    if (tp.z >= 0.999) {
      gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
      vHeat = 0.0;
      vIsWeft = 1.0;
      vWeftFade = 0.0;
      vDepth = 1.0;
      vLivePulse = 0.0;
      vStateHighlight = 0.0;
      vLockedBoost = 0.0;
      vStudioTick = 0.0;
      vUv = vec2(-2.0);
      vLocal = aQuadPos;
      return;
    }

    float decay = 1.0 - tp.z;
    float fade = decay * decay;
    float halfSpanPx = (${DISTURBANCE_RADIUS_CSS_PX}.0 * 0.82 + tp.w * 64.0) * uDpr * (0.65 + 0.35 * decay);
    float thicknessPx = (1.1 + fade * 0.85) * uDpr;

    vec2 segSize = vec2(
      (halfSpanPx * 2.0) / max(uResolution.x, 1.0),
      thicknessPx / max(uResolution.y, 1.0)
    );
    vec2 uvPos = tp.xy + aQuadPos * segSize;
    vec2 clip = uvPos * 2.0 - 1.0;
    clip.y = -clip.y;

    gl_Position = vec4(clip, 0.0, 1.0);
    vHeat = fade * (0.75 + tp.w * 0.45);
    vIsWeft = 1.0;
    vWeftFade = fade;
    vDepth = 1.0;
    vLivePulse = 0.0;
    vStateHighlight = 0.0;
    vLockedBoost = 0.0;
    vStudioTick = 0.0;
    vUv = uvPos;
    vLocal = aQuadPos;
    return;
  }

  float lineNorm = aInstance.x;
  float segIndex = aInstance.y;
  float segCount = aInstance.w;
  float yCenter = (segIndex + 0.5) / segCount;

  // Continuous delta-time idle drift (~6-12 px/s in outer margins) with irrational-ratio secondary wave so it never loops visibly
  float driftScale = mix(0.65, 1.35, depth);
  float marginFactor = mix(0.52, 1.32, smoothstep(0.10, 0.42, abs(lineNorm - 0.5)));
  float scrollPhase = uScrollProgress * 4.6;
  float primaryWave =
    sin(yCenter * 2.25 - uTime * (0.56 * driftScale) + scrollPhase + lineNorm * 10.7 + phase * 6.2831 + uScenePhase * 0.65) * 0.0088;
  float secondaryWave =
    cos(yCenter * 1.18 + uTime * (0.173 * driftScale) - scrollPhase * 0.38 + lineNorm * 5.9 + phase * 3.14159) * 0.0048;
  float tertiaryWave =
    sin(yCenter * 0.72 + uTime * (0.089 * driftScale) + lineNorm * 3.7) * 0.0026;
  float baseDrift = (primaryWave + secondaryWave + tertiaryWave) * driftScale * marginFactor;

  float wRoute = uAnchorWeights[0];
  float wCompare = uAnchorWeights[1];
  float wCanvas = uAnchorWeights[2];
  float wStudio = uAnchorWeights[3];
  float wControl = uAnchorWeights[4];

  // Start from continuous loose drift, dampened cleanly as Control lattice takes over
  float xPos = lineNorm + baseDrift * (1.0 - wControl * 0.94);

  // Critically damped scroll-velocity trailing stretch & gentle settle (zero stepping/snapping)
  float velBell = sin(yCenter * 3.1415926);
  float velBend = uScrollVelocity * velBell * 0.011 * mix(0.45, 1.2, depth) * (1.0 - wControl * 0.72);
  xPos += velBend;

  // Subtle Section 07 scene-change phase ripple in outer margins (zero clutter behind copy)
  if (uScenePulse > 0.004) {
    xPos += sin(yCenter * 3.0 + uScenePhase + phase * 6.2831) * 0.0052 * uScenePulse * marginFactor * (1.0 - wControl * 0.8);
  }

  float stateHighlight = abs(uScrollVelocity) * 0.14 * smoothstep(0.24, 0.46, abs(lineNorm - 0.5));
  float studioTick = 0.0;
  float widthBonus = 0.0;

  // 02 · ROUTE: curve warp threads clearly toward 3 node points inside the Route card
  if (wRoute > 0.005) {
    vec4 r = uAnchorRects[0];
    float cardCy = clamp((r.y + r.w) * 0.5, 0.14, 0.86);
    float nodeIdx = floor(clamp(lineNorm * 3.0, 0.0, 2.999));
    float nodeX = mix(r.x + (r.z - r.x) * 0.16, r.x + (r.z - r.x) * 0.84, nodeIdx / 2.0);
    float yBell = exp(-pow((yCenter - cardCy) / 0.30, 2.0));
    float targetX = mix(lineNorm, nodeX, yBell * 0.72);
    xPos = mix(xPos, targetX + baseDrift * 0.38 + velBend * 0.5, wRoute);
    float distNode = abs(xPos - nodeX);
    float nodeConverge = smoothstep(0.055, 0.0, distNode) * yBell;
    stateHighlight = max(stateHighlight, wRoute * nodeConverge * 0.72);
    widthBonus += wRoute * nodeConverge * 1.25;
  }

  // 03 · COMPARE: split into parallel bundles aligned to the Compare card's lane columns
  if (wCompare > 0.005) {
    vec4 r = uAnchorRects[1];
    float cardW = max(0.18, r.z - r.x);
    float laneA = r.x + cardW * 0.25;
    float laneB = r.x + cardW * 0.75;
    float marginL = max(0.05, r.x * 0.5);
    float marginR = min(0.95, r.z + (1.0 - r.z) * 0.5);

    float bundleX = lineNorm < 0.25 ? marginL
      : lineNorm < 0.5 ? laneA
      : lineNorm < 0.75 ? laneB
      : marginR;
    float localSpread = (fract(lineNorm * 4.0) - 0.5) * 0.07;
    xPos = mix(xPos, bundleX + localSpread + baseDrift * 0.28 + velBend * 0.45, wCompare);
    float laneRail = smoothstep(0.02, 0.0, min(abs(xPos - laneA), abs(xPos - laneB)));
    stateHighlight = max(stateHighlight, wCompare * laneRail * 0.42);
  }

  // 04 · CANVAS: bend threads distinctly around the Canvas card's rect, outlining an architectural plane
  if (wCanvas > 0.005) {
    vec4 r = uAnchorRects[2];
    float padX = 0.022;
    float padY = 0.036;
    float inY = smoothstep(r.y - padY, r.y + 0.02, yCenter) * (1.0 - smoothstep(r.w - 0.02, r.w + padY, yCenter));
    float cx = (r.x + r.z) * 0.5;
    float halfW = max(0.12, (r.z - r.x) * 0.5 + padX);
    float relX = lineNorm - cx;
    float targetX = lineNorm;
    float outlineEdge = 0.0;
    if (abs(relX) < halfW * 1.32) {
      float side = relX < 0.0 ? -1.0 : 1.0;
      float edgeHug = cx + side * (halfW + abs(relX) * 0.14);
      targetX = mix(lineNorm, edgeHug, inY * 0.94);
      outlineEdge = smoothstep(0.045, 0.0, abs(abs(targetX - cx) - halfW)) * inY;
    }
    xPos = mix(xPos, targetX + baseDrift * 0.24 + velBend * 0.4, wCanvas);
    stateHighlight = max(stateHighlight, wCanvas * outlineEdge * 0.74);
    widthBonus += wCanvas * outlineEdge * 1.45;
  }

  // 05 · STUDIO: align outer rails with regular film-strip perforation tick marks along Studio card
  if (wStudio > 0.005) {
    vec4 r = uAnchorRects[3];
    float inY = smoothstep(r.y - 0.05, r.y + 0.02, yCenter) * (1.0 - smoothstep(r.w - 0.02, r.w + 0.05, yCenter));
    float railL = max(0.04, r.x - 0.024);
    float railR = min(0.96, r.z + 0.024);
    float distRail = min(abs(lineNorm - railL), abs(lineNorm - railR));
    float nearRail = smoothstep(0.075, 0.0, distRail);
    float perfWave = smoothstep(0.60, 0.88, cos(yCenter * 44.0) * 0.5 + 0.5);
    studioTick = wStudio * inY * nearRail * perfWave;
    stateHighlight = max(stateHighlight, studioTick * 0.16);
    float snapX = abs(lineNorm - railL) < abs(lineNorm - railR)
      ? mix(lineNorm, railL, nearRail * 0.45)
      : mix(lineNorm, railR, nearRail * 0.45);
    xPos = mix(xPos, snapX + baseDrift * 0.24 + velBend * 0.35, wStudio);
  }

  // 06 · CONTROL: straight, perfectly ordered vertical lattice + one vermilion "locked" thread
  float lockedBoost = 0.0;
  if (wControl > 0.005) {
    xPos = mix(xPos, lineNorm, wControl);
    lockedBoost = wControl * isLocked;
  }

  // Launch weave-tightening: draw threads smoothly toward central axis with crisp tension
  if (uTighten > 0.002) {
    float tightenedX = 0.5 + (lineNorm - 0.5) * 0.24;
    xPos = mix(xPos, tightenedX, uTighten * 0.86);
    stateHighlight = max(stateHighlight, uTighten * 0.78);
    widthBonus += uTighten * 0.65;
  }

  // Optional Zero-Gravity (Release [G]): smooth continuous buoyant ribbons
  if (uZeroGravity > 0.002) {
    float waveA = sin(yCenter * 3.4 + uTime * 0.95 + phase * 12.56) * 0.068;
    float waveB = cos(yCenter * 1.9 - uTime * 0.62 + lineNorm * 9.4) * 0.032;
    xPos += (waveA + waveB) * uZeroGravity * mix(0.55, 1.05, depth);
    stateHighlight = max(stateHighlight, uZeroGravity * 0.20);
  }

  vec2 baseUv = vec2(xPos, yCenter);

  // Sparse 2-4% "live" vermilion threads carry a continuous traveling vertical pulse + Section 07 scene-change pulse
  float livePulse = 0.0;
  if (isLive > 0.5) {
    float wavePos = fract(yCenter - uTime * 0.16 + phase);
    float distToPulse = abs(wavePos - 0.5);
    livePulse = exp(-(distToPulse * distToPulse) / 0.016) * (1.0 - wControl * 0.85);
    if (uScenePulse > 0.004) {
      float sceneWaveY = 1.0 - uScenePulse;
      float dScene = abs(yCenter - sceneWaveY);
      float sceneFlash = exp(-(dScene * dScene) / 0.022) * uScenePulse;
      livePulse = max(livePulse, sceneFlash);
    }
  }

  // Pointer / touch attraction: Hero threads bend gently TOWARD pointer by <= 6px (damped)
  float heat = 0.0;
  float dispPx = 0.0;
  float radiusPx = ${DISTURBANCE_RADIUS_CSS_PX}.0 * uDpr;
  float maxBendPx = ${MAX_POINTER_BEND_CSS_PX}.0 * uDpr;
  vec2 basePx = baseUv * uResolution;

  for (int i = 0; i < ${TRAIL_CAPACITY}; i++) {
    vec4 tp = uTrail[i];
    if (tp.z >= 0.999) continue;

    vec2 deltaPx = basePx - (tp.xy * uResolution);
    float distPx = length(deltaPx);
    if (distPx > radiusPx * 2.15) continue;

    float radial = exp(-(distPx * distPx) / (radiusPx * radiusPx * 0.54));

    float colorDecay = 1.0 - tp.z;
    heat += radial * colorDecay * colorDecay * (0.65 + tp.w * 0.55);

    float sAge = uSpringAge[i];
    if (sAge < 0.999) {
      float sDecay = 1.0 - sAge;
      float damped = sDecay * sDecay;
      float depthResponse = mix(0.55, 1.0, depth);
      float pullDir = clamp(-deltaPx.x / max(radiusPx * 0.45, 1.0), -1.0, 1.0);
      dispPx += radial * damped * maxBendPx * depthResponse * pullDir;
    }
  }

  float dispX = clamp(dispPx, -maxBendPx, maxBendPx) / max(uResolution.x, 1.0);
  heat = clamp(heat, 0.0, 1.25);

  float depthThickness = mix(0.85, 1.25, depth);
  float tickWidthBonus = studioTick * 3.2;
  float lockedWidthBonus = lockedBoost * 0.7;
  float thicknessPx = (depthThickness + clamp(heat + livePulse * 0.4, 0.0, 1.0) * 0.65 + tickWidthBonus + widthBonus + lockedWidthBonus) * uDpr;
  float velStretch = 1.0 + abs(uScrollVelocity) * 0.28;
  float segHeightUv = mix((1.0 / segCount) * 1.10 * velStretch, (1.0 / segCount) * 0.52, studioTick);

  vec2 segSize = vec2(
    thicknessPx / max(uResolution.x, 1.0),
    segHeightUv
  );

  vec2 uvPos = vec2(baseUv.x + dispX, baseUv.y) + aQuadPos * segSize;
  vec2 clip = uvPos * 2.0 - 1.0;
  clip.y = -clip.y;

  gl_Position = vec4(clip, 0.0, 1.0);
  vHeat = heat;
  vIsWeft = 0.0;
  vWeftFade = 0.0;
  vDepth = depth;
  vLivePulse = livePulse;
  vStateHighlight = stateHighlight;
  vLockedBoost = lockedBoost;
  vStudioTick = studioTick;
  vUv = uvPos;
  vLocal = aQuadPos;
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in float vHeat;
in float vIsWeft;
in float vWeftFade;
in float vDepth;
in float vLivePulse;
in float vStateHighlight;
in float vLockedBoost;
in float vStudioTick;
in vec2 vUv;
in vec2 vLocal;

uniform vec2 uResolution;
uniform float uDpr;
uniform vec3 uBaseColor;
uniform vec3 uAccentColor;
uniform float uBaseAlpha;
uniform float uAccentAlpha;
uniform float uWeftAlpha;
uniform float uIsMobile;
uniform vec4 uAnchorRects[${ANCHOR_COUNT}];
uniform vec4 uReadableRects[${READABLE_CAPACITY}]; // padded left, top, right, bottom in UV [0..1]
uniform int uReadableCount;

out vec4 fragColor;

float computeReadableMask(vec2 uv) {
  float insideMax = 0.0;
  float feather = 0.026;
  for (int i = 0; i < ${READABLE_CAPACITY}; i++) {
    if (i >= uReadableCount) break;
    vec4 r = uReadableRects[i];
    if (r.z <= r.x || r.w <= r.y) continue;
    float sx = smoothstep(r.x - feather, r.x + 0.004, uv.x) *
               (1.0 - smoothstep(r.z - 0.004, r.z + feather, uv.x));
    float sy = smoothstep(r.y - feather, r.y + 0.004, uv.y) *
               (1.0 - smoothstep(r.w - 0.004, r.w + feather, uv.y));
    insideMax = max(insideMax, sx * sy);
  }
  return insideMax;
}

float computeNearCardBuffer(vec2 uv) {
  vec2 bufUv = vec2(${CARD_LIVE_BUFFER_CSS_PX}.0 * uDpr) / max(uResolution, vec2(1.0));
  float nearMax = 0.0;
  for (int i = 0; i < ${ANCHOR_COUNT}; i++) {
    vec4 r = uAnchorRects[i];
    if (r.z <= r.x || r.w <= r.y) continue;
    float sx = smoothstep(r.x - bufUv.x - 0.008, r.x - bufUv.x, uv.x) *
               (1.0 - smoothstep(r.z + bufUv.x, r.z + bufUv.x + 0.008, uv.x));
    float sy = smoothstep(r.y - bufUv.y - 0.008, r.y - bufUv.y, uv.y) *
               (1.0 - smoothstep(r.w + bufUv.y, r.w + bufUv.y + 0.008, uv.y));
    nearMax = max(nearMax, sx * sy);
  }
  return nearMax;
}

void main() {
  float edgeFadeX = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x);
  float outerMask = edgeFadeX;

  // Strictly keep ALL threads out of [data-readable] text columns (0% inside padded text rects)
  float readableMask = computeReadableMask(vUv);
  float textClearance = 1.0 - readableMask;

  // Keep live vermilion threads strictly > 24px away from every container/card edge
  float nearCardMask = computeNearCardBuffer(vUv);

  if (vIsWeft > 0.5) {
    float taperX = smoothstep(0.5, 0.05, abs(vLocal.x));
    float edgeY = smoothstep(0.5, 0.1, abs(vLocal.y));
    float alpha = uWeftAlpha * vWeftFade * taperX * edgeY * outerMask * textClearance;
    fragColor = vec4(uAccentColor, clamp(alpha, 0.0, 0.85));
    return;
  }

  // Suppress live vermilion threads behind readable copy AND within 24px of any card/container edge
  float safeLivePulse = vLivePulse * textClearance * (1.0 - nearCardMask);
  float safeLocked = vLockedBoost * textClearance * (1.0 - nearCardMask);

  // Keep central copy column calm (<= 6% alpha behind copy in both themes) while keeping outer margins & weave states crisp
  float centerBand = smoothstep(0.10, 0.36, abs(vUv.x - 0.5));
  float centerAttenuation = mix(0.095, 1.0, centerBand);
  float effectiveClearance = textClearance * mix(centerAttenuation, 1.0, clamp(vStateHighlight + vStudioTick, 0.0, 1.0) * centerBand);

  float depthAlpha = mix(0.58, 1.34, vDepth);
  float activeMix = clamp(vHeat + safeLivePulse * 0.92 + vStateHighlight + safeLocked, 0.0, 1.0);
  vec3 col = mix(uBaseColor, uAccentColor, activeMix);

  float baseA = (uBaseAlpha * depthAlpha + vStudioTick * 0.30) * effectiveClearance;
  float activeA = uAccentAlpha * activeMix * effectiveClearance;
  float alpha = (baseA + activeA) * outerMask;

  alpha *= smoothstep(0.5, 0.12, abs(vLocal.x));

  fragColor = vec4(col, clamp(alpha, 0.0, 0.88));
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

interface ThreadSpec {
  xNorm: number;
  depth: number;
  isLive: number;
  phase: number;
  isLocked: number;
  priority: number;
}

/**
 * Packs dynamic weft instances FIRST (0..TRAIL_CAPACITY-1), followed by warp threads
 * ordered by even spatial priority (outer live/locked threads first, then interleaved across
 * the full viewport width). That allows zero-stall adaptive density downgrades by simply
 * adjusting the draw instance count — no GPU buffer reallocation!
 */
function buildLayeredWarpAndWeftInstances(isMobile: boolean): {
  instanceData: Float32Array;
  metaData: Float32Array;
  totalCount: number;
  warpInstanceCount: number;
} {
  const warpSegs = 28;
  const layers = isMobile
    ? [
        { count: 14, depth: 0.0 },
        { count: 10, depth: 0.5 },
        { count: 6, depth: 1.0 },
      ]
    : [
        { count: 28, depth: 0.0 },
        { count: 20, depth: 0.5 },
        { count: 12, depth: 1.0 },
      ];

  const threads: ThreadSpec[] = [];
  let globalThreadIndex = 0;

  for (const layer of layers) {
    for (let c = 0; c < layer.count; c++) {
      const jitter = ((globalThreadIndex * 37) % 100) / 10000;
      const xNorm = Math.min(
        0.99,
        Math.max(0.01, (c + 0.5) / layer.count + jitter)
      );
      const isLive =
        layer.depth === 1.0 &&
        (c === 0 || (!isMobile && c === layer.count - 1))
          ? 1.0
          : 0.0;
      const isLocked = layer.depth === 1.0 && c === layer.count - 1 ? 1.0 : 0.0;
      const phase = ((globalThreadIndex * 0.6180339) % 1 + 1) % 1;
      // Priority 0: live/locked gutter threads; Priority 1: even threads; Priority 2: odd threads
      const priority = isLive > 0.5 || isLocked > 0.5 ? 0 : c % 2 === 0 ? 1 : 2;
      threads.push({
        xNorm,
        depth: layer.depth,
        isLive,
        phase,
        isLocked,
        priority,
      });
      globalThreadIndex += 1;
    }
  }

  threads.sort((a, b) => a.priority - b.priority);

  const warpInstanceCount = threads.length * warpSegs;
  const totalCount = TRAIL_CAPACITY + warpInstanceCount;
  const instanceData = new Float32Array(totalCount * 4);
  const metaData = new Float32Array(totalCount * 4);

  let offset = 0;

  // 1. Dynamic weft slots first so they are ALWAYS drawn regardless of density tier
  for (let i = 0; i < TRAIL_CAPACITY; i++) {
    instanceData[offset] = i;
    instanceData[offset + 1] = 0;
    instanceData[offset + 2] = 1; // dynamic weft
    instanceData[offset + 3] = 1;

    metaData[offset] = 1.0;
    metaData[offset + 1] = 0.0;
    metaData[offset + 2] = 0.0;
    metaData[offset + 3] = 0.0;
    offset += 4;
  }

  // 2. Priority-ordered warp threads
  for (const thread of threads) {
    for (let s = 0; s < warpSegs; s++) {
      instanceData[offset] = thread.xNorm;
      instanceData[offset + 1] = s;
      instanceData[offset + 2] = 0; // warp
      instanceData[offset + 3] = warpSegs;

      metaData[offset] = thread.depth;
      metaData[offset + 1] = thread.isLive;
      metaData[offset + 2] = thread.phase;
      metaData[offset + 3] = thread.isLocked;
      offset += 4;
    }
  }

  return { instanceData, metaData, totalCount, warpInstanceCount };
}

interface GlPipeline {
  program: WebGLProgram;
  vs: WebGLShader;
  fs: WebGLShader;
  vao: WebGLVertexArrayObject;
  quadBuf: WebGLBuffer;
  instBuf: WebGLBuffer;
  metaBuf: WebGLBuffer;
  totalCount: number;
  warpInstanceCount: number;
  uResolution: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uScrollProgress: WebGLUniformLocation | null;
  uScrollVelocity: WebGLUniformLocation | null;
  uScenePulse: WebGLUniformLocation | null;
  uScenePhase: WebGLUniformLocation | null;
  uAnchorRects: WebGLUniformLocation | null;
  uAnchorWeights: WebGLUniformLocation | null;
  uReadableRects: WebGLUniformLocation | null;
  uReadableCount: WebGLUniformLocation | null;
  uTrail: WebGLUniformLocation | null;
  uSpringAge: WebGLUniformLocation | null;
  uBaseColor: WebGLUniformLocation | null;
  uAccentColor: WebGLUniformLocation | null;
  uBaseAlpha: WebGLUniformLocation | null;
  uAccentAlpha: WebGLUniformLocation | null;
  uWeftAlpha: WebGLUniformLocation | null;
  uIsMobile: WebGLUniformLocation | null;
  uTighten: WebGLUniformLocation | null;
  uZeroGravity: WebGLUniformLocation | null;
}

function initPipeline(
  gl: WebGL2RenderingContext,
  isMobile: boolean
): GlPipeline | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  const vao = gl.createVertexArray();
  const quadBuf = gl.createBuffer();
  const instBuf = gl.createBuffer();
  const metaBuf = gl.createBuffer();
  if (!vao || !quadBuf || !instBuf || !metaBuf) {
    if (quadBuf) gl.deleteBuffer(quadBuf);
    if (instBuf) gl.deleteBuffer(instBuf);
    if (metaBuf) gl.deleteBuffer(metaBuf);
    if (vao) gl.deleteVertexArray(vao);
    gl.deleteProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }

  gl.bindVertexArray(vao);

  const quadVertices = new Float32Array([
    -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5,
  ]);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, quadVertices, gl.STATIC_DRAW);
  const aQuadPos = gl.getAttribLocation(program, 'aQuadPos');
  gl.enableVertexAttribArray(aQuadPos);
  gl.vertexAttribPointer(aQuadPos, 2, gl.FLOAT, false, 0, 0);

  const { instanceData, metaData, totalCount, warpInstanceCount } =
    buildLayeredWarpAndWeftInstances(isMobile);

  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  gl.bufferData(gl.ARRAY_BUFFER, instanceData, gl.STATIC_DRAW);
  const aInstance = gl.getAttribLocation(program, 'aInstance');
  gl.enableVertexAttribArray(aInstance);
  gl.vertexAttribPointer(aInstance, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(aInstance, 1);

  gl.bindBuffer(gl.ARRAY_BUFFER, metaBuf);
  gl.bufferData(gl.ARRAY_BUFFER, metaData, gl.STATIC_DRAW);
  const aMeta = gl.getAttribLocation(program, 'aMeta');
  gl.enableVertexAttribArray(aMeta);
  gl.vertexAttribPointer(aMeta, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(aMeta, 1);

  gl.bindVertexArray(null);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  return {
    program,
    vs,
    fs,
    vao,
    quadBuf,
    instBuf,
    metaBuf,
    totalCount,
    warpInstanceCount,
    uResolution: gl.getUniformLocation(program, 'uResolution'),
    uDpr: gl.getUniformLocation(program, 'uDpr'),
    uTime: gl.getUniformLocation(program, 'uTime'),
    uScrollProgress: gl.getUniformLocation(program, 'uScrollProgress'),
    uScrollVelocity: gl.getUniformLocation(program, 'uScrollVelocity'),
    uScenePulse: gl.getUniformLocation(program, 'uScenePulse'),
    uScenePhase: gl.getUniformLocation(program, 'uScenePhase'),
    uAnchorRects: gl.getUniformLocation(program, 'uAnchorRects[0]'),
    uAnchorWeights: gl.getUniformLocation(program, 'uAnchorWeights[0]'),
    uReadableRects: gl.getUniformLocation(program, 'uReadableRects[0]'),
    uReadableCount: gl.getUniformLocation(program, 'uReadableCount'),
    uTrail: gl.getUniformLocation(program, 'uTrail[0]'),
    uSpringAge: gl.getUniformLocation(program, 'uSpringAge[0]'),
    uBaseColor: gl.getUniformLocation(program, 'uBaseColor'),
    uAccentColor: gl.getUniformLocation(program, 'uAccentColor'),
    uBaseAlpha: gl.getUniformLocation(program, 'uBaseAlpha'),
    uAccentAlpha: gl.getUniformLocation(program, 'uAccentAlpha'),
    uWeftAlpha: gl.getUniformLocation(program, 'uWeftAlpha'),
    uIsMobile: gl.getUniformLocation(program, 'uIsMobile'),
    uTighten: gl.getUniformLocation(program, 'uTighten'),
    uZeroGravity: gl.getUniformLocation(program, 'uZeroGravity'),
  };
}

function disposePipeline(gl: WebGL2RenderingContext, pipe: GlPipeline | null) {
  if (!pipe) return;
  gl.deleteBuffer(pipe.quadBuf);
  gl.deleteBuffer(pipe.instBuf);
  gl.deleteBuffer(pipe.metaBuf);
  gl.deleteVertexArray(pipe.vao);
  gl.deleteProgram(pipe.program);
  gl.deleteShader(pipe.vs);
  gl.deleteShader(pipe.fs);
}

export function WeaveCanvas() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { resolvedTheme } = useTheme();
  const isDarkRef = useRef(true);
  const redrawStaticRef = useRef<(() => void) | null>(null);
  const [webglReady, setWebglReady] = useState(false);

  useEffect(() => {
    isDarkRef.current = resolvedTheme !== 'light';
    redrawStaticRef.current?.();
  }, [resolvedTheme]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const staticMode = isStaticMotionPreferred();

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      premultipliedAlpha: true,
    });
    if (!gl) {
      return;
    }

    let isMobileViewport = window.innerWidth < 640;
    let pipeline = initPipeline(gl, isMobileViewport);
    if (!pipeline) {
      return;
    }

    const trail: TrailPoint[] = [];
    const trailUniformData = new Float32Array(TRAIL_CAPACITY * 4);
    const springUniformData = new Float32Array(TRAIL_CAPACITY);

    const targetAnchorRects = new Float32Array(ANCHOR_COUNT * 4);
    const smoothAnchorRects = new Float32Array(ANCHOR_COUNT * 4);
    const targetAnchorWeights = new Float32Array(ANCHOR_COUNT);
    const smoothAnchorWeights = new Float32Array(ANCHOR_COUNT);

    const readableRectsData = new Float32Array(READABLE_CAPACITY * 4);
    let readableCount = 0;

    // Cached DOM references to avoid synchronous querySelectorAll on every scroll frame
    let cachedAnchors: (HTMLElement | null)[] = [];
    let cachedReadables: HTMLElement[] = [];
    const refreshDomNodeCache = () => {
      cachedAnchors = ANCHOR_NAMES.map((name) =>
        document.querySelector<HTMLElement>(`[data-weave-anchor="${name}"]`)
      );
      cachedReadables = Array.from(
        document.querySelectorAll<HTMLElement>('[data-readable]')
      );
    };
    refreshDomNodeCache();

    let lastPointer: { x: number; y: number; time: number } | null = null;
    let dprCeiling = MAX_DPR;
    let currentDpr = Math.min(window.devicePixelRatio || 1, dprCeiling);
    let density = 1.0;
    let isOnscreen = true;
    let isContextLost = false;
    let unsubSharedRaf: (() => void) | null = null;
    let firstFrameRendered = false;
    let rectsDirty = true;
    let lastRectMeasureMs = -1000;
    const mountTimeMs = performance.now();

    // Continuous delta-time shader clock (never freezes when idle, never jumps on tab switch)
    let elapsedTimeSec = 0;

    // Critically damped scroll progress & scroll velocity
    let prevScrollY = window.scrollY;
    let smoothScrollProgress = 0;
    let smoothScrollVel = 0;
    let scrollVelDeriv = 0;

    // Section 07 scene-change pulse & phase shift
    let scenePulseStartSec = -10;
    let targetScenePhase = 0;
    let smoothScenePhase = 0;

    // Gradual adaptive-quality watchdog (lowers density FIRST with 0ms stall -> then DPR if sustained; never halts uTime)
    let lastFrameTime = mountTimeMs;
    let sampleCount = 0;
    let accumDelta = 0;
    let consecutiveSlowWindows = 0;

    const getActiveInstanceCount = () => {
      if (!pipeline) return 0;
      const activeWarp = Math.floor(pipeline.warpInstanceCount * density);
      return TRAIL_CAPACITY + activeWarp;
    };

    const getDominantState = (): string => {
      let bestIdx = -1;
      let bestWeight = 0.22;
      for (let i = 0; i < ANCHOR_COUNT; i++) {
        if (smoothAnchorWeights[i] > bestWeight) {
          bestWeight = smoothAnchorWeights[i];
          bestIdx = i;
        }
      }
      return bestIdx >= 0 ? ANCHOR_NAMES[bestIdx] : 'hero';
    };

    const measureDomRects = (nowMs: number, force = false) => {
      if (!force && nowMs - lastRectMeasureMs < RECT_MEASURE_THROTTLE_MS) {
        return;
      }
      lastRectMeasureMs = nowMs;
      rectsDirty = false;
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);

      if (cachedAnchors.length < ANCHOR_COUNT) {
        refreshDomNodeCache();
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
        const rawW = Math.max(0, 1 - distFromMid / 0.62);
        targetAnchorWeights[i] = rawW * rawW * (3 - 2 * rawW);
      }

      const padX = READABLE_PAD_CSS_PX / vw;
      const padY = 18 / vh;
      if (cachedReadables.length === 0) {
        cachedReadables = Array.from(
          document.querySelectorAll<HTMLElement>('[data-readable]')
        );
      }

      const scored: { rect: DOMRect; dist: number }[] = [];
      for (const el of cachedReadables) {
        if (!el.isConnected) continue;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > -80 && rect.top < vh + 80) {
          const cy = (rect.top + rect.bottom) * 0.5;
          scored.push({ rect, dist: Math.abs(cy - vh * 0.5) });
        }
      }
      scored.sort((a, b) => a.dist - b.dist);
      const count = Math.min(READABLE_CAPACITY, scored.length);
      readableCount = count;

      for (let i = 0; i < READABLE_CAPACITY; i++) {
        const base = i * 4;
        const entry = scored[i];
        if (entry) {
          readableRectsData[base] = Math.max(0, entry.rect.left / vw - padX);
          readableRectsData[base + 1] = Math.max(0, entry.rect.top / vh - padY);
          readableRectsData[base + 2] = Math.min(1, entry.rect.right / vw + padX);
          readableRectsData[base + 3] = Math.min(1, entry.rect.bottom / vh + padY);
        } else {
          readableRectsData[base] = -2;
          readableRectsData[base + 1] = -2;
          readableRectsData[base + 2] = -2;
          readableRectsData[base + 3] = -2;
        }
      }
    };

    const resize = () => {
      currentDpr = Math.max(
        MIN_DPR,
        Math.min(window.devicePixelRatio || 1, dprCeiling)
      );
      isMobileViewport = window.innerWidth < 640;
      const width = Math.max(
        1,
        Math.floor(container.clientWidth || window.innerWidth)
      );
      const height = Math.max(
        1,
        Math.floor(container.clientHeight || window.innerHeight)
      );
      const targetW = Math.floor(width * currentDpr);
      const targetH = Math.floor(height * currentDpr);

      // Guard against redundant WebGL2 framebuffer reallocations (eliminates scroll stalls!)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        gl.viewport(0, 0, targetW, targetH);
      }
      container.setAttribute('data-webgl-dpr', String(currentDpr));
      container.setAttribute('data-webgl-density', String(density));
      rectsDirty = true;
    };

    let tightenStartMs = -1;
    let tightenDurationMs = 540;
    let targetGravity = 0;
    let smoothGravity = 0;

    const drawSingleFrame = (
      now: number,
      dtMs: number,
      staticComposed: boolean
    ) => {
      if (!pipeline || isContextLost) return;

      const dtSec = Math.min(0.05, Math.max(0.001, dtMs * 0.001));

      if (rectsDirty || staticComposed) {
        measureDomRects(now, !firstFrameRendered || staticComposed);
        if (!firstFrameRendered || staticComposed) {
          smoothAnchorRects.set(targetAnchorRects);
          smoothAnchorWeights.set(targetAnchorWeights);
        }
      }

      let scenePulseValue = 0;
      if (!staticComposed) {
        // 1. Continuous delta-time shader clock
        elapsedTimeSec += dtSec;

        // 2. Scroll progress & critically damped scroll velocity (omega = 9.5 rad/s, zeta = 1.0)
        const currentScrollY = window.scrollY;
        const maxScroll = Math.max(
          1,
          document.documentElement.scrollHeight - window.innerHeight
        );
        const rawProgress = Math.min(1, Math.max(0, currentScrollY / maxScroll));
        const rawVelPxPerMs = (currentScrollY - prevScrollY) / Math.max(8, dtMs);
        prevScrollY = currentScrollY;
        const targetVel = Math.max(-1, Math.min(1, rawVelPxPerMs / 2.2));

        smoothScrollProgress +=
          (rawProgress - smoothScrollProgress) * (1 - Math.exp(-dtSec * 12));

        const omega = 9.5;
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
        smoothScrollVel = Math.abs(nextVel) < 0.0004 ? 0 : nextVel;
        scrollVelDeriv = Math.abs(nextDeriv) < 0.0004 ? 0 : nextDeriv;

        // 3. 600–900ms out-expo cross-fade between the 6 weave states (tau = 0.24s -> 95% in 720ms)
        const stateAlpha = 1 - Math.exp(-dtSec / 0.24);
        const rectAlpha = 1 - Math.exp(-dtSec / 0.11);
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

        // 4. Section 07 scene-change pulse & cumulative phase shift
        smoothScenePhase +=
          (targetScenePhase - smoothScenePhase) * (1 - Math.exp(-dtSec / 0.26));
        const pulseElapsed = elapsedTimeSec - scenePulseStartSec;
        if (pulseElapsed >= 0 && pulseElapsed < 0.78) {
          const pNorm = pulseElapsed / 0.78;
          scenePulseValue = Math.pow(1 - pNorm, 2.4);
        }

        const gravAlpha = 1 - Math.exp(-dtSec / 0.14);
        smoothGravity += (targetGravity - smoothGravity) * gravAlpha;
        if (Math.abs(targetGravity - smoothGravity) < 0.002) {
          smoothGravity = targetGravity;
        }
      }

      let tightenValue = 0;
      if (!staticComposed && tightenStartMs >= 0) {
        const elapsed = Math.max(0, now - tightenStartMs);
        const t = Math.min(1, elapsed / Math.max(200, tightenDurationMs));
        tightenValue = 1 - Math.pow(1 - t, 3);
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.useProgram(pipeline.program);
      gl.bindVertexArray(pipeline.vao);

      gl.uniform2f(pipeline.uResolution, canvas.width, canvas.height);
      gl.uniform1f(pipeline.uDpr, currentDpr);
      gl.uniform1f(pipeline.uTime, staticComposed ? 3.4 : elapsedTimeSec);
      gl.uniform1f(
        pipeline.uScrollProgress,
        staticComposed ? 0.0 : smoothScrollProgress
      );
      gl.uniform1f(
        pipeline.uScrollVelocity,
        staticComposed ? 0.0 : smoothScrollVel
      );
      gl.uniform1f(pipeline.uScenePulse, staticComposed ? 0.0 : scenePulseValue);
      gl.uniform1f(pipeline.uScenePhase, staticComposed ? 0.0 : smoothScenePhase);
      gl.uniform1f(pipeline.uIsMobile, isMobileViewport ? 1.0 : 0.0);
      gl.uniform1f(pipeline.uTighten, tightenValue);
      gl.uniform1f(pipeline.uZeroGravity, staticComposed ? 0.0 : smoothGravity);
      gl.uniform4fv(pipeline.uAnchorRects, smoothAnchorRects);
      gl.uniform1fv(pipeline.uAnchorWeights, smoothAnchorWeights);
      gl.uniform4fv(pipeline.uReadableRects, readableRectsData);
      gl.uniform1i(pipeline.uReadableCount, readableCount);

      if (isDarkRef.current) {
        gl.uniform3f(pipeline.uBaseColor, 0.953, 0.949, 0.933);
        gl.uniform3f(pipeline.uAccentColor, 1.0, 0.337, 0.188);
        gl.uniform1f(pipeline.uBaseAlpha, 0.24);
        gl.uniform1f(pipeline.uAccentAlpha, 0.78);
        gl.uniform1f(pipeline.uWeftAlpha, 0.74);
      } else {
        // Warm Paper archival graphite ink & Signal Vermilion (center behind copy strictly <= 6%)
        gl.uniform3f(pipeline.uBaseColor, 0.055, 0.052, 0.048);
        gl.uniform3f(pipeline.uAccentColor, 0.86, 0.235, 0.11);
        gl.uniform1f(pipeline.uBaseAlpha, 0.44);
        gl.uniform1f(pipeline.uAccentAlpha, 0.84);
        gl.uniform1f(pipeline.uWeftAlpha, 0.76);
      }

      for (let i = 0; i < TRAIL_CAPACITY; i++) {
        const base = i * 4;
        if (staticComposed && i === 0) {
          trailUniformData[base] = 0.88;
          trailUniformData[base + 1] = 0.44;
          trailUniformData[base + 2] = 0.42;
          trailUniformData[base + 3] = 0.45;
          springUniformData[i] = 0.25;
          continue;
        }
        const pt = !staticComposed ? trail[i] : undefined;
        if (pt) {
          const ageMs = now - pt.time;
          const weftAgeNorm = ageMs / WEFT_FADE_MS;
          if (weftAgeNorm < 1.0) {
            trailUniformData[base] = pt.x;
            trailUniformData[base + 1] = pt.y;
            trailUniformData[base + 2] = weftAgeNorm;
            trailUniformData[base + 3] = pt.velocity;
            springUniformData[i] = Math.min(1.0, ageMs / SPRING_BACK_MS);
            continue;
          }
        }
        trailUniformData[base] = -2.0;
        trailUniformData[base + 1] = -2.0;
        trailUniformData[base + 2] = 1.0;
        trailUniformData[base + 3] = 0.0;
        springUniformData[i] = 1.0;
      }
      gl.uniform4fv(pipeline.uTrail, trailUniformData);
      gl.uniform1fv(pipeline.uSpringAge, springUniformData);

      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, getActiveInstanceCount());

      if (!firstFrameRendered) {
        firstFrameRendered = true;
        setWebglReady(true);
      }
    };

    // Under prefers-reduced-motion or Save-Data: render a real composed static frame (no rAF loop)
    if (staticMode) {
      let settleTimer = 0;
      const drawStatic = () => {
        resize();
        drawSingleFrame(performance.now(), 16.67, true);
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
        disposePipeline(gl, pipeline);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      };
    }

    const pushSample = (clientX: number, clientY: number) => {
      if (!isOnscreen || isContextLost) return;
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);
      const x = clientX / vw;
      const y = clientY / vh;
      if (x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return;

      const now = performance.now();
      let velocity = 0.25;
      if (lastPointer) {
        const dx = x - lastPointer.x;
        const dy = y - lastPointer.y;
        const dt = Math.max(8, now - lastPointer.time);
        const speed = Math.hypot(dx, dy) / (dt / 1000);
        velocity = Math.min(1.5, Math.max(0.2, speed * 0.55));
      }
      lastPointer = { x, y, time: now };

      trail.unshift({ x, y, time: now, velocity });
      if (trail.length > TRAIL_CAPACITY) {
        trail.length = TRAIL_CAPACITY;
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      pushSample(event.clientX, event.clientY);
    };

    const handleTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (touch) {
        pushSample(touch.clientX, touch.clientY);
      }
    };

    const handleScroll = () => {
      rectsDirty = true;
    };

    const pulseTimers: number[] = [];
    const handleWeavePulse = (event: Event) => {
      if (!isOnscreen || isContextLost) return;
      const custom = event as CustomEvent<{
        fromX?: number;
        fromY?: number;
        toX?: number;
        toY?: number;
      }>;
      const fromX = custom.detail?.fromX ?? 0.5;
      const fromY = custom.detail?.fromY ?? 0.6;
      const toX = custom.detail?.toX ?? 0.5;
      const toY = custom.detail?.toY ?? 0.78;
      const steps = 6;
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const timerId = window.setTimeout(() => {
          if (!isOnscreen || isContextLost) return;
          const x = fromX + (toX - fromX) * t;
          const y = fromY + (toY - fromY) * t;
          trail.unshift({
            x,
            y,
            time: performance.now(),
            velocity: 1.25,
          });
          if (trail.length > TRAIL_CAPACITY) {
            trail.length = TRAIL_CAPACITY;
          }
        }, i * 38);
        pulseTimers.push(timerId);
      }
    };

    const handleScenePulse = () => {
      if (!isOnscreen || isContextLost) return;
      scenePulseStartSec = elapsedTimeSec;
      targetScenePhase += 0.42;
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
      if (document.hidden || !isOnscreen || isContextLost || !pipeline) {
        stopLoop();
        return;
      }

      const rawDt = now - lastFrameTime;
      lastFrameTime = now;
      const effectiveDt = rawDt > 0 && rawDt < 500 ? rawDt : 16.67;

      if (firstFrameRendered && rawDt > 0 && rawDt < 500) {
        weavePerf.recordFrame(rawDt, {
          dpr: currentDpr,
          density,
          instanceCount: getActiveInstanceCount(),
          activeState: getDominantState(),
          scrollVelocity: smoothScrollVel,
        });

        // Gradual adaptive-quality watchdog after boot grace window (zero-stall density step first, DPR only on sustained lag; never stops uTime!)
        if (now - mountTimeMs > WATCHDOG_BOOT_GRACE_MS) {
          accumDelta += Math.min(rawDt, 45);
          sampleCount += 1;
          if (sampleCount >= 45) {
            const avgMs = accumDelta / sampleCount;
            if (avgMs > FPS_WATCHDOG_FRAME_MS) {
              consecutiveSlowWindows += 1;
              if (consecutiveSlowWindows >= 2) {
                consecutiveSlowWindows = 0;
                if (density > MIN_DENSITY) {
                  const prevDensity = density;
                  density = Math.max(
                    MIN_DENSITY,
                    Number((density - 0.25).toFixed(2))
                  );
                  container.setAttribute('data-webgl-density', String(density));
                  weavePerf.recordWatchdog({
                    atMs: Math.round(now - mountTimeMs),
                    reason: `Density step (avg ${avgMs.toFixed(1)}ms)`,
                    fromDpr: currentDpr,
                    toDpr: currentDpr,
                    fromDensity: prevDensity,
                    toDensity: density,
                  });
                } else if (currentDpr > MIN_DPR) {
                  const prevDpr = currentDpr;
                  dprCeiling = Math.max(
                    MIN_DPR,
                    Number((currentDpr - 0.25).toFixed(2))
                  );
                  resize();
                  weavePerf.recordWatchdog({
                    atMs: Math.round(now - mountTimeMs),
                    reason: `DPR step (avg ${avgMs.toFixed(1)}ms)`,
                    fromDpr: prevDpr,
                    toDpr: currentDpr,
                    fromDensity: density,
                    toDensity: density,
                  });
                }
              }
            } else {
              consecutiveSlowWindows = 0;
            }
            accumDelta = 0;
            sampleCount = 0;
          }
        }
      }

      drawSingleFrame(now, effectiveDt, false);
    };

    const startLoop = () => {
      if (
        unsubSharedRaf !== null ||
        document.hidden ||
        !isOnscreen ||
        isContextLost ||
        !pipeline
      ) {
        return;
      }
      lastFrameTime = performance.now();
      prevScrollY = window.scrollY;
      container.setAttribute('data-webgl-dpr', String(currentDpr));
      container.setAttribute('data-webgl-density', String(density));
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

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      isContextLost = true;
      stopLoop();
      setWebglReady(false);
      void import('@sentry/nextjs')
        .then((Sentry) => {
          Sentry.captureMessage('showcase_weave_webgl_context_lost', {
            level: 'warning',
            tags: { surface: 'showcase_weave' },
          });
        })
        .catch(() => {
          // Ignore telemetry failure
        });
    };

    const handleContextRestored = () => {
      isContextLost = false;
      pipeline = initPipeline(gl, isMobileViewport);
      if (pipeline) {
        resize();
        firstFrameRendered = false;
        startLoop();
      }
    };

    attachWeavePerfDebugHandle();
    resize();

    // Observe ONLY the fixed viewport container (never document.body, which stalls GPU on hydration/layout shifts)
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
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('looma:weave-pulse', handleWeavePulse);
    window.addEventListener('looma:weave-scene-pulse', handleScenePulse);
    window.addEventListener('looma:weave-tighten', handleWeaveTighten);
    window.addEventListener('looma:weave-gravity', handleWeaveGravity);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    startLoop();

    return () => {
      stopLoop();
      for (const id of pulseTimers) {
        window.clearTimeout(id);
      }
      resizeObserver.disconnect();
      intersectionObserver?.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', resize);
      window.removeEventListener('looma:weave-pulse', handleWeavePulse);
      window.removeEventListener('looma:weave-scene-pulse', handleScenePulse);
      window.removeEventListener('looma:weave-tighten', handleWeaveTighten);
      window.removeEventListener('looma:weave-gravity', handleWeaveGravity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      disposePipeline(gl, pipeline);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-testid="weave-canvas-container"
      data-webgl-ready={webglReady ? 'true' : 'false'}
      data-webgl-watchdog="active"
      className="pointer-events-none fixed inset-0 z-0 h-[100dvh] w-screen overflow-hidden"
    >
      {/* Pre-rendered per-theme SVG poster fallback (no-WebGL / before boot) */}
      <svg
        data-testid="weave-poster-fallback"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className={`absolute inset-0 h-full w-full transition-opacity duration-500 ${
          webglReady ? 'opacity-0' : 'opacity-100'
        }`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="looma-warp-poster"
            width="36"
            height="120"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="18"
              y1="0"
              x2="18"
              y2="120"
              stroke="var(--border-hairline)"
              strokeWidth="1"
            />
          </pattern>
          <radialGradient id="looma-warp-center-mask" cx="50%" cy="42%" r="58%">
            <stop offset="0%" stopColor="white" stopOpacity="0" />
            <stop offset="46%" stopColor="white" stopOpacity="0.1" />
            <stop offset="82%" stopColor="white" stopOpacity="0.92" />
            <stop offset="100%" stopColor="white" stopOpacity="0.28" />
          </radialGradient>
          <mask id="looma-poster-fade">
            <rect width="1440" height="900" fill="url(#looma-warp-center-mask)" />
          </mask>
        </defs>
        <rect
          width="1440"
          height="900"
          fill="url(#looma-warp-poster)"
          mask="url(#looma-poster-fade)"
        />
        <path
          d="M 72 0 Q 94 420 72 900"
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth="1.25"
          strokeOpacity="0.45"
        />
        <path
          d="M 1368 0 Q 1342 460 1368 900"
          fill="none"
          stroke="var(--accent-primary)"
          strokeWidth="1.25"
          strokeOpacity="0.45"
        />
        <line
          x1="1332"
          y1="260"
          x2="1332"
          y2="640"
          stroke="var(--accent-primary)"
          strokeWidth="2.5"
          strokeDasharray="10 18"
          strokeOpacity="0.32"
        />
      </svg>

      {/* Single fixed full-viewport (100dvh) WebGL2 instanced Weave canvas */}
      <canvas
        ref={canvasRef}
        data-testid="weave-webgl-canvas"
        className={`h-full w-full transition-opacity duration-500 ${
          webglReady ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
