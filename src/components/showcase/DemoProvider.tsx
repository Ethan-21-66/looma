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
  savePendingLaunchIntent,
  type ShowcaseLaunchMode,
} from '@/lib/showcase/launch-intent';
import {
  isStaticMotionPreferred,
  subscribeRaf,
} from '@/lib/showcase/raf-scheduler';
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
      'Plan a 3-day Kyoto architectural walking itinerary with transit timing and quiet coffee stops.',
    illustrativeModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'],
    simLatencyMs: 34,
    simTokens: 148,
    streamBlocks: [
      {
        type: 'heading',
        segments: [{ text: '3-Day Kyoto Architectural Walk', style: 'plain' }],
      },
      {
        type: 'ordered-list',
        items: [
          [
            { text: 'Day 1 · Okazaki & Higashiyama:', style: 'bold' },
            { text: ' Begin at ', style: 'plain' },
            { text: 'Kyoto City Kyocera Museum of Art', style: 'bold' },
            { text: ' (', style: 'plain' },
            { text: 'Tozai Line · Higashiyama Sta.', style: 'code' },
            {
              text: '), walk northeast to the red-brick aqueduct at ',
              style: 'plain',
            },
            { text: 'Nanzen-ji', style: 'bold' },
            { text: ', then ride west to ', style: 'plain' },
            { text: 'Weekenders Coffee', style: 'bold' },
            { text: ' off Tominokoji Street.', style: 'plain' },
          ],
          [
            { text: 'Day 2 · Kitayama & Central Kyoto:', style: 'bold' },
            { text: ' Ride north to Tadao Ando’s open-air ', style: 'plain' },
            { text: 'Garden of Fine Arts', style: 'bold' },
            { text: ' (', style: 'plain' },
            { text: 'Karasuma Line · Kitayama Sta.', style: 'code' },
            { text: '), then head south into Nakagyo for pour-over at ', style: 'plain' },
            { text: 'Kurasu Ebisugawa', style: 'bold' },
            { text: '.', style: 'plain' },
          ],
          [
            { text: 'Day 3 · Karasuma Oike & Kawaramachi-Shichijo:', style: 'bold' },
            { text: ' Walk Kengo Kuma’s ', style: 'plain' },
            { text: 'ShinPuhKan', style: 'bold' },
            { text: ' courtyard (', style: 'plain' },
            { text: 'Karasuma Oike Sta.', style: 'code' },
            {
              text: '), continue south on the Karasuma Line to Gojo, and finish at ',
              style: 'plain',
            },
            { text: 'Kaikado Café', style: 'bold' },
            { text: ' in a century-old listed building.', style: 'plain' },
          ],
        ],
      },
    ],
    srSummary:
      'Scene 01 complete: Auto-Route classified the 3-day Kyoto architectural walking itinerary via gemini-3.5-flash-lite and streamed transit timing and coffee stops from gemini-4-hydrogen.',
  },
  {
    id: 'compare',
    tabLabel: 'Parallel Model Compare',
    sidebarLabel: 'Parallel Compare',
    shortLabel: 'Compare',
    policyLabel: 'Split Arena · Blind A/B/C/D · AI Judge',
    mode: 'compare',
    defaultPrompt:
      'Compare two ways to explain recursion to a beginner: one visual analogy, one minimal code example.',
    illustrativeModels: ['gemini-4-hydrogen', 'openai/gpt-oss-120b'],
    simLatencyMs: 42,
    simTokens: 126,
    streamBlocks: [],
    compareLaneA: {
      revealedModel: 'gemini-4-hydrogen',
      latencyLabel: '1.1s',
      speedLabel: '94 tok/s',
      blocks: [
        {
          type: 'paragraph',
          segments: [{ text: 'Visual Analogy · Nested Wooden Dolls', style: 'bold' }],
        },
        {
          type: 'bullet-list',
          items: [
            [
              {
                text: 'Picture opening a wooden Matryoshka doll to find a smaller copy of the exact same shape inside.',
                style: 'plain',
              },
            ],
            [
              {
                text: 'You apply one simple rule — open the next doll — until you reach the tiniest solid piece.',
                style: 'plain',
              },
            ],
            [
              { text: 'That final solid doll is the ', style: 'plain' },
              { text: 'base case', style: 'code' },
              { text: ' that stops the loop and lets every layer close back up.', style: 'plain' },
            ],
          ],
        },
      ],
    },
    compareLaneB: {
      revealedModel: 'openai/gpt-oss-120b',
      latencyLabel: '1.5s',
      speedLabel: '71 tok/s',
      blocks: [
        {
          type: 'paragraph',
          segments: [{ text: 'Minimal Code · countdown(n)', style: 'bold' }],
        },
        {
          type: 'bullet-list',
          items: [
            [
              { text: 'Start with the stopping check: ', style: 'plain' },
              { text: 'if (n === 0) return;', style: 'code' },
              { text: ' so the calls never run forever.', style: 'plain' },
            ],
            [
              { text: 'Print ', style: 'plain' },
              { text: 'n', style: 'code' },
              { text: ', then call ', style: 'plain' },
              { text: 'countdown(n - 1)', style: 'code' },
              { text: ' to shrink the input by one each step.', style: 'plain' },
            ],
            [
              { text: 'Calling ', style: 'plain' },
              { text: 'countdown(3)', style: 'code' },
              { text: ' outputs 3, 2, 1 and returns cleanly at 0.', style: 'plain' },
            ],
          ],
        },
      ],
    },
    srSummary:
      'Scene 02 complete: Parallel Compare streamed a visual Matryoshka analogy and a minimal countdown(n) recursion example side by side in Blind Split Arena.',
  },
  {
    id: 'canvas',
    tabLabel: 'Living Canvas Live Artifact',
    sidebarLabel: 'Living Canvas',
    shortLabel: 'Canvas',
    policyLabel: 'Living Canvas · CSP Sandbox · Versioned',
    mode: 'canvas',
    defaultPrompt:
      'Turn this weekly project update into a clean, interactive one-page HTML status card.',
    illustrativeModels: ['gemini-4-hydrogen'],
    simLatencyMs: 46,
    simTokens: 114,
    streamBlocks: [],
    canvasCodeV2: `<section class="status-card">
  <header>
    <span>WEEKLY STATUS · Q2 LAUNCH</span>
    <span>DRAFT · v2</span>
  </header>
  <dl class="metrics">
    <div><dt>Shipped</dt><dd>3 / 5</dd></div>
    <div><dt>Blockers</dt><dd>1 Open</dd></div>
  </dl>
</section>`,
    canvasCodeV3: `<section class="status-card">
  <header>
    <span>WEEKLY STATUS · Q2 LAUNCH</span>
    <span>ON TRACK · v3</span>
  </header>
  <dl class="metrics">
    <div><dt>Shipped</dt><dd>4 / 5</dd></div>
    <div><dt>Blockers</dt><dd>0 Open</dd></div>
    <div><dt>Check-in</dt><dd>Fri 10:00</dd></div>
  </dl>
</section>`,
    srSummary:
      'Scene 03 complete: Living Canvas rendered a weekly Q2 Launch HTML status card inside a sealed CSP sandbox with v2 and v3 snapshots.',
  },
  {
    id: 'studio',
    tabLabel: 'Media Studio and BYOK Telemetry',
    sidebarLabel: 'Studio & BYOK',
    shortLabel: 'Studio & BYOK',
    policyLabel: 'Kling Studio · kling-v1.6 · BYOK Vault',
    mode: 'studio',
    defaultPrompt:
      'Storyboard a sunlit Kyoto timber pavilion at dusk with slow tracking motion and warm architectural shadows.',
    illustrativeModels: ['kling-v1.6'],
    simLatencyMs: 31,
    simTokens: 72,
    streamBlocks: [],
    srSummary:
      'Scene 04 complete: Media Studio queued two architectural storyboard frames alongside the server-side AES-256-GCM BYOK key vault and daily USD spend cap.',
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
  isSimulatingPulse: boolean;
  reducedMotion: boolean;
  isDesktopViewport: boolean;
  scrollSynced: boolean;
  customPrompt: string;
  submittedCustomPrompt: string | null;
  blindVote: 'A' | 'B' | null;
  modelsRevealed: boolean;
  canvasVersion: 'v2' | 'v3';
  selectScene: (index: number, fromUser?: boolean) => void;
  applyScrollScrub: (totalFraction: number) => void;
  togglePaused: () => void;
  resumeAutoTour: () => void;
  setHoverFocusPause: (paused: boolean) => void;
  triggerTakeover: () => void;
  setCustomPrompt: (value: string) => void;
  runTakeoverPrompt: (promptOverride?: string) => void;
  castBlindVote: (lane: 'A' | 'B', fromAuto?: boolean) => void;
  toggleModelsRevealed: (force?: boolean, fromAuto?: boolean) => void;
  setCanvasVersion: (version: 'v2' | 'v3', fromAuto?: boolean) => void;
  persistLaunchIntent: () => void;
  launchUrl: string;
}

const DemoContext = createContext<DemoContextValue | null>(null);

const INITIAL_SCENE_PROGRESS = 0.39; // Prompt bubble + route badge visible immediately; streams in ~136ms (<= 180ms)

export function DemoProvider({
  active = true,
  scrollSyncEnabled = false,
  children,
}: {
  active?: boolean;
  scrollSyncEnabled?: boolean;
  children: ReactNode;
}) {
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);
  const [progress, setProgress] = useState(INITIAL_SCENE_PROGRESS);
  const [isPaused, setIsPaused] = useState(false);
  const [isHoveredOrFocused, setIsHoveredOrFocused] = useState(false);
  const [takeoverActive, setTakeoverActive] = useState(false);
  const [isSimulatingPulse, setIsSimulatingPulse] = useState(false);
  const [manualOverride, setManualOverride] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(true);
  const [customPrompt, setCustomPromptState] = useState(
    DEMO_SCENES[0].defaultPrompt
  );
  const [submittedCustomPrompt, setSubmittedCustomPrompt] = useState<
    string | null
  >(null);
  const [blindVote, setBlindVote] = useState<'A' | 'B' | null>(null);
  const [modelsRevealed, setModelsRevealed] = useState(false);
  const [canvasVersion, setCanvasVersionState] = useState<'v2' | 'v3'>('v3');

  const progressRef = useRef(INITIAL_SCENE_PROGRESS);
  const activeSceneIdxRef = useRef(0);
  const simulateTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncViewportAndMotion = () => {
      const staticMode = isStaticMotionPreferred();
      const desktop =
        typeof window !== 'undefined' ? window.innerWidth >= 1024 : true;
      setReducedMotion(staticMode);
      setIsDesktopViewport(desktop);
      if (staticMode || !desktop) {
        setIsPaused(true);
        setProgress(1);
        progressRef.current = 1;
        setCanvasVersionState('v3');
      } else if (progressRef.current >= 1 && !takeoverActive) {
        progressRef.current = INITIAL_SCENE_PROGRESS;
        setProgress(INITIAL_SCENE_PROGRESS);
        setIsPaused(false);
      }
    };

    const id = window.setTimeout(syncViewportAndMotion, 0);
    window.addEventListener('resize', syncViewportAndMotion, { passive: true });
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('resize', syncViewportAndMotion);
    };
  }, [takeoverActive]);

  useEffect(() => {
    return () => {
      if (simulateTimerRef.current !== null) {
        window.clearTimeout(simulateTimerRef.current);
      }
    };
  }, []);

  const activeScene = DEMO_SCENES[activeSceneIndex] ?? DEMO_SCENES[0];
  const scrollSynced =
    scrollSyncEnabled &&
    isDesktopViewport &&
    !reducedMotion &&
    !takeoverActive &&
    !isPaused &&
    !manualOverride;

  // Desktop-only default rAF autoplay (below 1024px: defaults paused for tap-to-advance, plays only if user taps Play).
  useEffect(() => {
    if (
      !active ||
      (!isDesktopViewport && !manualOverride) ||
      reducedMotion ||
      isPaused ||
      isHoveredOrFocused ||
      takeoverActive ||
      scrollSynced
    ) {
      return;
    }

    return subscribeRaf((_now, dt) => {
      const next = progressRef.current + dt / SCENE_DURATION_MS;
      if (next >= 1) {
        progressRef.current = INITIAL_SCENE_PROGRESS;
        setProgress(INITIAL_SCENE_PROGRESS);
        setBlindVote(null);
        setModelsRevealed(false);
        setActiveSceneIndex((prev) => {
          const nextIdx = (prev + 1) % DEMO_SCENES.length;
          activeSceneIdxRef.current = nextIdx;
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
    });
  }, [
    active,
    isDesktopViewport,
    isHoveredOrFocused,
    isPaused,
    manualOverride,
    reducedMotion,
    scrollSynced,
    takeoverActive,
  ]);

  const applyScrollScrub = useCallback(
    (totalFraction: number) => {
      if (!scrollSynced) return;
      const clamped = Math.min(0.9999, Math.max(0, totalFraction));
      const scaled = clamped * DEMO_SCENES.length;
      const targetIdx = Math.min(DEMO_SCENES.length - 1, Math.floor(scaled));
      const localProgress = Math.min(1, Math.max(0, scaled - targetIdx));
      // Keep scene readable immediately upon scroll entry (bias progress to >= 0.48 so content is visible)
      const visualProgress = Math.min(1, 0.46 + localProgress * 0.54);

      if (targetIdx !== activeSceneIdxRef.current) {
        activeSceneIdxRef.current = targetIdx;
        setActiveSceneIndex(targetIdx);
        setCustomPromptState(DEMO_SCENES[targetIdx].defaultPrompt);
        setSubmittedCustomPrompt(null);
        setBlindVote(null);
        setModelsRevealed(false);
        setCanvasVersionState(
          DEMO_SCENES[targetIdx].id === 'canvas' ? 'v2' : 'v3'
        );
      }
      progressRef.current = visualProgress;
      setProgress(visualProgress);
    },
    [scrollSynced]
  );

  const selectScene = useCallback(
    (index: number, fromUser = true) => {
      const bounded =
        ((index % DEMO_SCENES.length) + DEMO_SCENES.length) % DEMO_SCENES.length;
      activeSceneIdxRef.current = bounded;
      setActiveSceneIndex(bounded);
      setCustomPromptState(DEMO_SCENES[bounded].defaultPrompt);
      setSubmittedCustomPrompt(null);
      setBlindVote(null);
      setModelsRevealed(false);
      if (fromUser) {
        setManualOverride(true);
      }
      const isStatic =
        reducedMotion || !isDesktopViewport || (fromUser && takeoverActive);
      setCanvasVersionState(
        !isStatic && DEMO_SCENES[bounded].id === 'canvas' ? 'v2' : 'v3'
      );
      if (isStatic) {
        progressRef.current = 1;
        setProgress(1);
      } else {
        const nextProg = isPaused ? 1 : INITIAL_SCENE_PROGRESS;
        progressRef.current = nextProg;
        setProgress(nextProg);
      }
    },
    [isDesktopViewport, isPaused, reducedMotion, takeoverActive]
  );

  const resumeAutoTour = useCallback(() => {
    if (simulateTimerRef.current !== null) {
      window.clearTimeout(simulateTimerRef.current);
      simulateTimerRef.current = null;
    }
    setIsSimulatingPulse(false);
    setTakeoverActive(false);
    setManualOverride(false);
    setSubmittedCustomPrompt(null);
    setBlindVote(null);
    setModelsRevealed(false);
    setCanvasVersionState(activeScene.id === 'canvas' ? 'v2' : 'v3');
    setCustomPromptState(activeScene.defaultPrompt);
    if (isDesktopViewport && !reducedMotion) {
      setIsPaused(false);
      progressRef.current = INITIAL_SCENE_PROGRESS;
      setProgress(INITIAL_SCENE_PROGRESS);
    } else {
      setIsPaused(true);
      progressRef.current = 1;
      setProgress(1);
    }
  }, [activeScene.defaultPrompt, activeScene.id, isDesktopViewport, reducedMotion]);

  const togglePaused = useCallback(() => {
    setIsPaused((prev) => {
      const nextPaused = !prev;
      if (!nextPaused) {
        setTakeoverActive(false);
        setManualOverride(true);
        setSubmittedCustomPrompt(null);
        if (progressRef.current >= 0.99) {
          progressRef.current = INITIAL_SCENE_PROGRESS;
          setProgress(INITIAL_SCENE_PROGRESS);
        }
      }
      return nextPaused;
    });
  }, []);

  const triggerTakeover = useCallback(() => {
    setTakeoverActive(true);
    setManualOverride(true);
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
      if (simulateTimerRef.current !== null) {
        window.clearTimeout(simulateTimerRef.current);
        simulateTimerRef.current = null;
      }

      setTakeoverActive(true);
      setManualOverride(true);
      setIsPaused(true);
      setCanvasVersionState('v3');
      setCustomPromptState(nextPrompt);

      if (isStaticMotionPreferred()) {
        setIsSimulatingPulse(false);
        progressRef.current = 1;
        setProgress(1);
        setSubmittedCustomPrompt(nextPrompt);
        return;
      }

      // 250ms spinner / routing pulse before streaming the simulated reply
      setIsSimulatingPulse(true);
      setSubmittedCustomPrompt(nextPrompt);
      simulateTimerRef.current = window.setTimeout(() => {
        setIsSimulatingPulse(false);
        progressRef.current = 1;
        setProgress(1);
        simulateTimerRef.current = null;
      }, 250);
    },
    [customPrompt]
  );

  const castBlindVote = useCallback((lane: 'A' | 'B', fromAuto = false) => {
    if (!fromAuto) {
      setTakeoverActive(true);
      setManualOverride(true);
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
        setManualOverride(true);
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
        setManualOverride(true);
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

  const persistLaunchIntent = useCallback(() => {
    const promptForLaunch = sanitizeShowcasePrompt(
      takeoverActive ? customPrompt : activeScene.defaultPrompt
    );
    savePendingLaunchIntent({
      mode: activeScene.mode,
      prompt: promptForLaunch,
      openCanvas: activeScene.mode === 'canvas',
      fromShowcase: true,
      startTour: false,
      autoSend: false,
    });
  }, [activeScene.defaultPrompt, activeScene.mode, customPrompt, takeoverActive]);

  const value = useMemo<DemoContextValue>(
    () => ({
      scenes: DEMO_SCENES,
      activeSceneIndex,
      activeScene,
      progress,
      isPaused,
      isHoveredOrFocused,
      takeoverActive,
      isSimulatingPulse,
      reducedMotion,
      isDesktopViewport,
      scrollSynced,
      customPrompt,
      submittedCustomPrompt,
      blindVote,
      modelsRevealed,
      canvasVersion,
      selectScene,
      applyScrollScrub,
      togglePaused,
      resumeAutoTour,
      setHoverFocusPause: setIsHoveredOrFocused,
      triggerTakeover,
      setCustomPrompt,
      runTakeoverPrompt,
      castBlindVote,
      toggleModelsRevealed,
      setCanvasVersion,
      persistLaunchIntent,
      launchUrl,
    }),
    [
      activeScene,
      activeSceneIndex,
      applyScrollScrub,
      blindVote,
      canvasVersion,
      castBlindVote,
      customPrompt,
      isDesktopViewport,
      isHoveredOrFocused,
      isPaused,
      isSimulatingPulse,
      launchUrl,
      modelsRevealed,
      persistLaunchIntent,
      progress,
      reducedMotion,
      resumeAutoTour,
      runTakeoverPrompt,
      scrollSynced,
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
