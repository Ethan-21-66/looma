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

export const SCENE_DURATION_MS = 6600;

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
  streamMarkdown: string;
  compareLaneA?: {
    revealedModel: string;
    latencyLabel: string;
    speedLabel: string;
    content: string;
  };
  compareLaneB?: {
    revealedModel: string;
    latencyLabel: string;
    speedLabel: string;
    content: string;
  };
  canvasCode?: string;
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
    streamMarkdown: `### Orchestrated Route Plan *(Illustrative)*

1. **Pre-stream admission:** Acquire a per-tenant lease (\`MAX_CONCURRENT_STREAMS = 2\`) and verify daily/monthly USD spend caps before opening the upstream provider stream.
2. **Pre-first-token failover:** Prime the first token inside a \`12s\` timeout; fail over down \`MODEL_FALLBACK_CHAINS\` on HTTP \`429\`, \`402\`, or \`5xx\`.
3. **Keep-alive cadence:** Emit \`: ping\\n\\n\` heartbeats every \`15s\` and release leases inside \`cancel()\`.`,
    srSummary:
      'Simulated Smart Auto-Route and Streaming scene showing illustrative classification via gemini-3.5-flash-lite and streamed architecture guidance from gemini-4-hydrogen.',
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
    streamMarkdown:
      'Parallel Blind Mode streams armed across Split Arena lanes with line-by-line diff and AI Judge synthesis.',
    compareLaneA: {
      revealedModel: 'gemini-4-hydrogen',
      latencyLabel: '1.1s',
      speedLabel: '94 tok/s',
      content: `**Bounded Channel Backpressure**
- Enforces strict in-flight memory caps per tenant stream.
- Propagates consumer slowness directly to upstream reader pulls.
- Pairs cleanly with \`cancel()\` lease release on disconnect.`,
    },
    compareLaneB: {
      revealedModel: 'openai/gpt-oss-120b',
      latencyLabel: '1.6s',
      speedLabel: '68 tok/s',
      content: `**Token-Bucket Admission**
- Absorbs short request bursts while smoothing sustained RPS.
- Returns deterministic \`429\` + \`Retry-After\` before allocating streams.
- Complements concurrent lease guards at the edge proxy.`,
    },
    srSummary:
      'Simulated Parallel Model Compare scene demonstrating Blind Split Arena streaming across two masked lanes with per-lane latency, token speed, Blind Vote, and Reveal controls.',
  },
  {
    id: 'canvas',
    tabLabel: 'Living Canvas Live Artifact',
    sidebarLabel: 'Living Canvas',
    shortLabel: 'Canvas',
    policyLabel: 'Living Canvas · CSP Sandbox · v3 Active',
    mode: 'canvas',
    defaultPrompt:
      'Prototype a compact usage telemetry card in Living Canvas with tabular-nums counters and hairline borders.',
    illustrativeModels: ['gemini-4-hydrogen'],
    simLatencyMs: 48,
    simTokens: 96,
    streamMarkdown:
      'Opened **Living Canvas** in sandboxed CSP isolation (`v3 · Active`) with live HTML preview, version snapshots, and shareable export.',
    canvasCode: `<section class="looma-card">
  <header>
    <span>USAGE LEDGER · SIMULATED</span>
    <span>AES-256-GCM VAULT</span>
  </header>
  <dl class="metrics">
    <div><dt>Input</dt><dd>1,240 tok</dd></div>
    <div><dt>Cached</dt><dd>820 tok</dd></div>
    <div><dt>Spend</dt><dd>$0.0000</dd></div>
  </dl>
</section>`,
    srSummary:
      'Simulated Living Canvas Live Artifact scene displaying a sandboxed HTML telemetry card preview with versioned v1 to v3 history and CSP isolation.',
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
    streamMarkdown:
      'Queued idempotent **Kling AI Studio** (`kling-v1.6`) job with AES-256-GCM server-only BYOK protection and zero-history Privacy Mode controls.',
    srSummary:
      'Simulated Media Studio and BYOK Telemetry scene displaying Kling Studio storyboard frames alongside AES-256-GCM server-side encrypted key vault and daily USD spend cap bar.',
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
  selectScene: (index: number, fromUser?: boolean) => void;
  togglePaused: () => void;
  resumeAutoTour: () => void;
  setHoverFocusPause: (paused: boolean) => void;
  triggerTakeover: () => void;
  setCustomPrompt: (value: string) => void;
  runTakeoverPrompt: (promptOverride?: string) => void;
  castBlindVote: (lane: 'A' | 'B') => void;
  toggleModelsRevealed: () => void;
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

  const progressRef = useRef(0);

  useEffect(() => {
    const isReduced =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) ||
        document.documentElement.dataset.reducedMotion === 'true');
    const id = window.setTimeout(() => {
      setReducedMotion(isReduced);
      if (isReduced) {
        setIsPaused(true);
        setProgress(1);
        progressRef.current = 1;
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const activeScene = DEMO_SCENES[activeSceneIndex] ?? DEMO_SCENES[0];

  useEffect(() => {
    if (!active || reducedMotion || isPaused || isHoveredOrFocused || takeoverActive) {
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
      if (reducedMotion || (fromUser && takeoverActive)) {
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
    setCustomPromptState(activeScene.defaultPrompt);
    setIsPaused(false);
    progressRef.current = 0;
    setProgress(0);
  }, [activeScene.defaultPrompt]);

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
      setCustomPromptState(nextPrompt);
      setSubmittedCustomPrompt(nextPrompt);
    },
    [customPrompt]
  );

  const castBlindVote = useCallback((lane: 'A' | 'B') => {
    setTakeoverActive(true);
    setIsPaused(true);
    progressRef.current = 1;
    setProgress(1);
    setBlindVote(lane);
  }, []);

  const toggleModelsRevealed = useCallback(() => {
    setTakeoverActive(true);
    setIsPaused(true);
    progressRef.current = 1;
    setProgress(1);
    setModelsRevealed((prev) => !prev);
  }, []);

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
      selectScene,
      togglePaused,
      resumeAutoTour,
      setHoverFocusPause: setIsHoveredOrFocused,
      triggerTakeover,
      setCustomPrompt,
      runTakeoverPrompt,
      castBlindVote,
      toggleModelsRevealed,
      launchUrl,
    }),
    [
      activeScene,
      activeSceneIndex,
      blindVote,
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
