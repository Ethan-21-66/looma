'use client';

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  buildWorkspaceLaunchUrl,
  sanitizeShowcasePrompt,
  type ShowcaseLaunchMode,
} from '@/lib/showcase/launch-intent';
import type { StreamBlock } from '@/lib/showcase/stream-tokens';

export const SCENE_DURATION_MS = 6800;

export interface DemoSceneDefinition {
  id: 'route' | 'compare' | 'canvas' | 'studio';
  tabLabel: string;
  sidebarLabel: string;
  shortLabel: string;
  policyLabel: string;
  mode: ShowcaseLaunchMode;
  defaultPrompt: string;
  illustrativeModels: string[];
  simLatencyMs: number;
  simTokens: number;
  streamBlocks: StreamBlock[];
  compareLaneA?: {
    revealedModel: string;
    latencyLabel: string;
    speedLabel: string;
    blocks: StreamBlock[];
  };
  compareLaneB?: {
    revealedModel: string;
    latencyLabel: string;
    speedLabel: string;
    blocks: StreamBlock[];
  };
  canvasCodeV2?: string;
  canvasCodeV3?: string;
  srSummary: string;
}

export const DEMO_SCENES: readonly DemoSceneDefinition[] = [
  {
    id: 'route',
    tabLabel: 'Smart Auto-Route and Streaming',
    sidebarLabel: 'Auto-Route & Stream',
    shortLabel: 'Auto-Route',
    policyLabel: 'Policy: Balanced · Classifier: gemini-3.5-flash-lite',
    mode: 'chat',
    defaultPrompt:
      'Design a resilient SSE streaming route with per-tenant concurrency leases and automatic pre-first-token failover.',
    illustrativeModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
    simLatencyMs: 36,
    simTokens: 84,
    streamBlocks: [
      {
        type: 'heading',
        segments: [{ text: 'Orchestrated Route Plan', style: 'plain' }],
      },
      {
        type: 'ordered-list',
        items: [
          [
            { text: 'Pre-stream admission:', style: 'bold' },
            { text: ' Acquire a per-tenant lease (', style: 'plain' },
            { text: 'MAX_CONCURRENT_STREAMS = 2', style: 'code' },
            {
              text: ') and verify daily/monthly USD spend caps before opening the upstream provider stream.',
              style: 'plain',
            },
          ],
          [
            { text: 'Pre-first-token failover:', style: 'bold' },
            { text: ' Prime the first token inside a ', style: 'plain' },
            { text: '12s', style: 'code' },
            { text: ' timeout; fail over down ', style: 'plain' },
            { text: 'MODEL_FALLBACK_CHAINS', style: 'code' },
            { text: ' on HTTP ', style: 'plain' },
            { text: '429', style: 'code' },
            { text: ', ', style: 'plain' },
            { text: '402', style: 'code' },
            { text: ', or ', style: 'plain' },
            { text: '5xx', style: 'code' },
            { text: '.', style: 'plain' },
          ],
          [
            { text: 'Keep-alive cadence:', style: 'bold' },
            { text: ' Emit ', style: 'plain' },
            { text: ': ping\\n\\n', style: 'code' },
            { text: ' heartbeats every ', style: 'plain' },
            { text: '15s', style: 'code' },
            { text: ' and release leases inside ', style: 'plain' },
            { text: 'cancel()', style: 'code' },
            { text: '.', style: 'plain' },
          ],
        ],
      },
    ],
    srSummary:
      'Smart Auto-Route and Streaming preview showing classification via gemini-3.5-flash-lite and streamed architecture guidance from gemini-4-hydrogen.',
  },
  {
    id: 'compare',
    tabLabel: 'Parallel Model Compare',
    sidebarLabel: 'Parallel Compare',
    shortLabel: 'Compare',
    policyLabel: 'Split Arena · Blind A/B/C/D · AI Judge',
    mode: 'compare',
    defaultPrompt:
      'Compare bounded channel backpressure vs token-bucket admission for multi-tenant SSE streams.',
    illustrativeModels: ['gemini-4-hydrogen', 'openai/gpt-oss-120b'],
    simLatencyMs: 42,
    simTokens: 112,
    streamBlocks: [],
    compareLaneA: {
      revealedModel: 'gemini-4-hydrogen',
      latencyLabel: '1.1s',
      speedLabel: '94 tok/s',
      blocks: [
        {
          type: 'paragraph',
          segments: [{ text: 'Bounded Channel Backpressure', style: 'bold' }],
        },
        {
          type: 'bullet-list',
          items: [
            [
              {
                text: 'Enforces strict in-flight memory caps per tenant stream.',
                style: 'plain',
              },
            ],
            [
              {
                text: 'Propagates consumer slowness directly to upstream reader pulls.',
                style: 'plain',
              },
            ],
            [
              { text: 'Pairs cleanly with ', style: 'plain' },
              { text: 'cancel()', style: 'code' },
              { text: ' lease release on disconnect.', style: 'plain' },
            ],
          ],
        },
      ],
    },
    compareLaneB: {
      revealedModel: 'openai/gpt-oss-120b',
      latencyLabel: '1.6s',
      speedLabel: '68 tok/s',
      blocks: [
        {
          type: 'paragraph',
          segments: [{ text: 'Token-Bucket Admission', style: 'bold' }],
        },
        {
          type: 'bullet-list',
          items: [
            [
              {
                text: 'Absorbs short request bursts while smoothing sustained RPS.',
                style: 'plain',
              },
            ],
            [
              { text: 'Returns deterministic ', style: 'plain' },
              { text: '429', style: 'code' },
              { text: ' + ', style: 'plain' },
              { text: 'Retry-After', style: 'code' },
              { text: ' before allocating streams.', style: 'plain' },
            ],
            [
              {
                text: 'Complements concurrent lease guards at the edge proxy.',
                style: 'plain',
              },
            ],
          ],
        },
      ],
    },
    srSummary:
      'Parallel Model Compare preview demonstrating Blind Split Arena streaming across two masked lanes with per-lane latency, token speed, Blind Vote, and Reveal controls.',
  },
  {
    id: 'canvas',
    tabLabel: 'Living Canvas Live Artifact',
    sidebarLabel: 'Living Canvas',
    shortLabel: 'Canvas',
    policyLabel: 'Living Canvas · CSP Sandbox · Versioned',
    mode: 'canvas',
    defaultPrompt:
      'Prototype a compact usage telemetry card in Living Canvas with tabular-nums counters and hairline borders.',
    illustrativeModels: ['gemini-4-hydrogen'],
    simLatencyMs: 48,
    simTokens: 96,
    streamBlocks: [],
    canvasCodeV2: `<section class="looma-card">
  <header>
    <span>USAGE LEDGER</span>
    <span>DRAFT · v2</span>
  </header>
  <dl class="metrics">
    <div><dt>Input</dt><dd>1,040 tok</dd></div>
    <div><dt>Spend</dt><dd>$0.0000</dd></div>
  </dl>
</section>`,
    canvasCodeV3: `<section class="looma-card">
  <header>
    <span>USAGE LEDGER</span>
    <span>AES-256-GCM VAULT</span>
  </header>
  <dl class="metrics">
    <div><dt>Input</dt><dd>1,240 tok</dd></div>
    <div><dt>Cached</dt><dd>820 tok</dd></div>
    <div><dt>Spend</dt><dd>$0.0000</dd></div>
  </dl>
</section>`,
    srSummary:
      'Living Canvas Live Artifact preview displaying a sandboxed HTML telemetry card preview with versioned v2 to v3 history and CSP isolation.',
  },
  {
    id: 'studio',
    tabLabel: 'Media Studio and BYOK Telemetry',
    sidebarLabel: 'Studio & BYOK',
    shortLabel: 'Studio & BYOK',
    policyLabel: 'Kling Studio · kling-v1.6 · BYOK Vault',
    mode: 'studio',
    defaultPrompt:
      'Generate a dark obsidian architectural storyboard frame in Studio with crisp vermilion edge lighting.',
    illustrativeModels: ['kling-v1.6'],
    simLatencyMs: 31,
    simTokens: 64,
    streamBlocks: [],
    srSummary:
      'Media Studio and BYOK Telemetry preview displaying Kling Studio storyboard frames alongside AES-256-GCM server-side encrypted key vault and daily USD spend cap bar.',
  },
] as const;

interface DemoContextValue {
  scenes: readonly DemoSceneDefinition[];
  activeSceneIndex: number;
  activeScene: DemoSceneDefinition;
  progress: number;
  isPaused: boolean;
  isHoveredOrFocused: boolean;
  takeoverActive: boolean;
  reducedMotion: boolean;
  customPrompt: string;
  submittedCustomPrompt: string | null;
  blindVote: 'A' | 'B' | null;
  modelsRevealed: boolean;
  canvasVersion: 'v2' | 'v3';
  selectScene: (index: number, fromUser?: boolean) => void;
  togglePaused: () => void;
  resumeAutoTour: () => void;
  setHoverFocusPause: (paused: boolean) => void;
  triggerTakeover: () => void;
  setCustomPrompt: (value: string) => void;
  runTakeoverPrompt: (promptOverride?: string) => void;
  castBlindVote: (lane: 'A' | 'B', fromAuto?: boolean) => void;
  toggleModelsRevealed: (force?: boolean, fromAuto?: boolean) => void;
  setCanvasVersion: (version: 'v2' | 'v3', fromAuto?: boolean) => void;
  launchUrl: string;
}

const DemoContext = createContext<DemoContextValue | null>(null);

export function DemoProvider({
  active = true,
  children,
}: {
  active?: boolean;
  children: ReactNode;
}) {
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isHoveredOrFocused, setIsHoveredOrFocused] = useState(false);
  const [takeoverActive, setTakeoverActive] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [customPrompt, setCustomPromptState] = useState(
    DEMO_SCENES[0].defaultPrompt
  );
  const [submittedCustomPrompt, setSubmittedCustomPrompt] = useState<
    string | null
  >(null);
  const [blindVote, setBlindVote] = useState<'A' | 'B' | null>(null);
  const [modelsRevealed, setModelsRevealed] = useState(false);
  const [canvasVersion, setCanvasVersionState] = useState<'v2' | 'v3'>('v3');

  const progressRef = useRef(0);

  useEffect(() => {
    const isReduced =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.dataset.reducedMotion === 'true');
    const isSaveData =
      typeof navigator !== 'undefined' &&
      Boolean(
        (navigator as Navigator & { connection?: { saveData?: boolean } })
          .connection?.saveData
      );
    const staticMode = isReduced || isSaveData;

    const id = window.setTimeout(() => {
      setReducedMotion(staticMode);
      if (staticMode) {
        setIsPaused(true);
        setProgress(1);
        progressRef.current = 1;
        setCanvasVersionState('v3');
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const activeScene = DEMO_SCENES[activeSceneIndex] ?? DEMO_SCENES[0];

  useEffect(() => {
    if (
      !active ||
      reducedMotion ||
      isPaused ||
      isHoveredOrFocused ||
      takeoverActive
    ) {
      return;
    }

    let rafId = 0;
    let lastNow = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(120, Math.max(0, now - lastNow));
      lastNow = now;
      const next = progressRef.current + dt / SCENE_DURATION_MS;
      if (next >= 1) {
        progressRef.current = 0;
        setProgress(0);
        setBlindVote(null);
        setModelsRevealed(false);
        setActiveSceneIndex((prev) => {
          const nextIdx = (prev + 1) % DEMO_SCENES.length;
          setCustomPromptState(DEMO_SCENES[nextIdx].defaultPrompt);
          setCanvasVersionState(
            DEMO_SCENES[nextIdx].id === 'canvas' ? 'v2' : 'v3'
          );
          return nextIdx;
        });
      } else {
        progressRef.current = next;
        setProgress(next);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [active, isHoveredOrFocused, isPaused, reducedMotion, takeoverActive]);

  const selectScene = useCallback(
    (index: number, fromUser = true) => {
      const bounded =
        ((index % DEMO_SCENES.length) + DEMO_SCENES.length) % DEMO_SCENES.length;
      setActiveSceneIndex(bounded);
      setCustomPromptState(DEMO_SCENES[bounded].defaultPrompt);
      setSubmittedCustomPrompt(null);
      setBlindVote(null);
      setModelsRevealed(false);
      const isStatic = reducedMotion || (fromUser && takeoverActive);
      setCanvasVersionState(
        !isStatic && DEMO_SCENES[bounded].id === 'canvas' ? 'v2' : 'v3'
      );
      if (isStatic) {
        progressRef.current = 1;
        setProgress(1);
      } else {
        progressRef.current = 0;
        setProgress(0);
      }
    },
    [reducedMotion, takeoverActive]
  );

  const resumeAutoTour = useCallback(() => {
    setTakeoverActive(false);
    setSubmittedCustomPrompt(null);
    setBlindVote(null);
    setModelsRevealed(false);
    setCanvasVersionState(activeScene.id === 'canvas' ? 'v2' : 'v3');
    setCustomPromptState(activeScene.defaultPrompt);
    setIsPaused(false);
    progressRef.current = 0;
    setProgress(0);
  }, [activeScene.defaultPrompt, activeScene.id]);

  const togglePaused = useCallback(() => {
    setIsPaused((prev) => {
      const nextPaused = !prev;
      if (!nextPaused) {
        setTakeoverActive(false);
        setSubmittedCustomPrompt(null);
        if (progressRef.current >= 0.99) {
          progressRef.current = 0;
          setProgress(0);
        }
      }
      return nextPaused;
    });
  }, []);

  const triggerTakeover = useCallback(() => {
    setTakeoverActive(true);
    setIsPaused(true);
    progressRef.current = 1;
    setProgress(1);
    setCanvasVersionState('v3');
  }, []);

  const setCustomPrompt = useCallback((value: string) => {
    setCustomPromptState(value);
  }, []);

  const runTakeoverPrompt = useCallback(
    (promptOverride?: string) => {
      const nextPrompt = sanitizeShowcasePrompt(promptOverride ?? customPrompt);
      if (!nextPrompt) return;
      setTakeoverActive(true);
      setIsPaused(true);
      progressRef.current = 1;
      setProgress(1);
      setCanvasVersionState('v3');
      setCustomPromptState(nextPrompt);
      setSubmittedCustomPrompt(nextPrompt);
    },
    [customPrompt]
  );

  const castBlindVote = useCallback((lane: 'A' | 'B', fromAuto = false) => {
    if (!fromAuto) {
      setTakeoverActive(true);
      setIsPaused(true);
      progressRef.current = 1;
      setProgress(1);
    }
    setBlindVote(lane);
  }, []);

  const toggleModelsRevealed = useCallback(
    (force?: boolean, fromAuto = false) => {
      if (!fromAuto) {
        setTakeoverActive(true);
        setIsPaused(true);
        progressRef.current = 1;
        setProgress(1);
      }
      setModelsRevealed((prev) => (typeof force === 'boolean' ? force : !prev));
    },
    []
  );

  const setCanvasVersion = useCallback(
    (version: 'v2' | 'v3', fromAuto = false) => {
      if (!fromAuto) {
        setTakeoverActive(true);
        setIsPaused(true);
        progressRef.current = 1;
        setProgress(1);
      }
      setCanvasVersionState(version);
    },
    []
  );

  const launchUrl = useMemo(() => {
    const promptForLaunch = takeoverActive
      ? customPrompt
      : activeScene.defaultPrompt;
    return buildWorkspaceLaunchUrl({
      mode: activeScene.mode,
      prompt: promptForLaunch,
      from: 'showcase',
    });
  }, [activeScene, customPrompt, takeoverActive]);

  const value = useMemo<DemoContextValue>(
    () => ({
      scenes: DEMO_SCENES,
      activeSceneIndex,
      activeScene,
      progress,
      isPaused,
      isHoveredOrFocused,
      takeoverActive,
      reducedMotion,
      customPrompt,
      submittedCustomPrompt,
      blindVote,
      modelsRevealed,
      canvasVersion,
      selectScene,
      togglePaused,
      resumeAutoTour,
      setHoverFocusPause: setIsHoveredOrFocused,
      triggerTakeover,
      setCustomPrompt,
      runTakeoverPrompt,
      castBlindVote,
      toggleModelsRevealed,
      setCanvasVersion,
      launchUrl,
    }),
    [
      activeScene,
      activeSceneIndex,
      blindVote,
      canvasVersion,
      castBlindVote,
      customPrompt,
      isHoveredOrFocused,
      isPaused,
      launchUrl,
      modelsRevealed,
      progress,
      reducedMotion,
      resumeAutoTour,
      runTakeoverPrompt,
      selectScene,
      setCanvasVersion,
      setCustomPrompt,
      submittedCustomPrompt,
      takeoverActive,
      toggleModelsRevealed,
      togglePaused,
      triggerTakeover,
    ]
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemoStage(): DemoContextValue {
  const ctx = useContext(DemoContext);
  if (!ctx) {
    throw new Error('useDemoStage must be used inside <DemoProvider>');
  }
  return ctx;
}
