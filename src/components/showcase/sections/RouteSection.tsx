'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Cpu,
  RotateCcw,
  Route,
  Shield,
  Sparkles,
} from 'lucide-react';
import {
  IndexLabelDecode,
  LoomDivider,
} from '@/components/showcase/ShowcaseSystemPrimitives';
import { isStaticMotionPreferred } from '@/lib/showcase/raf-scheduler';
import { cn } from '@/lib/utils';

type RoutingPolicyKey = 'balanced' | 'fastest' | 'cheapest' | 'privacy';

interface PolicyRouteSpec {
  id: RoutingPolicyKey;
  label: string;
  intent: string;
  primaryModel: string;
  fallbackModel: string;
  gateNote: string;
  latencyMs: number;
}

const POLICY_ROUTES: readonly PolicyRouteSpec[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    intent: 'Architecture & Code',
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'openai/gpt-oss-120b',
    gateNote: 'Quality + latency equilibrium',
    latencyMs: 38,
  },
  {
    id: 'fastest',
    label: 'Fastest',
    intent: 'Rapid Synthesis',
    primaryModel: 'gemini-3.5-flash',
    fallbackModel: 'openai/gpt-oss-20b',
    gateNote: 'Lowest time-to-first-token',
    latencyMs: 22,
  },
  {
    id: 'cheapest',
    label: 'Cheapest',
    intent: 'High-Volume Triage',
    primaryModel: 'gemini-3.5-flash-lite',
    fallbackModel: 'allam-2-7b',
    gateNote: 'Lowest $/1M input + output',
    latencyMs: 19,
  },
  {
    id: 'privacy',
    label: 'Privacy-First',
    intent: 'Zero-History Audit',
    primaryModel: 'command-a-03-2025',
    fallbackModel: 'gemini-4-hydrogen',
    gateNote: 'No thread retention + BYOK',
    latencyMs: 41,
  },
] as const;

type FailoverPhase = 'nominal' | 'fault' | 'rerouted';

export function RouteSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const [hasEntered, setHasEntered] = useState(false);
  const [policyIdx, setPolicyIdx] = useState(0);
  const [runId, setRunId] = useState(0);
  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4>(4);
  const [failoverPhase, setFailoverPhase] = useState<FailoverPhase>('nominal');
  const stepTimersRef = useRef<number[]>([]);
  const failoverTimerRef = useRef<number | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activePolicy = POLICY_ROUTES[policyIdx] ?? POLICY_ROUTES[0];

  const clearStepTimers = useCallback(() => {
    for (const id of stepTimersRef.current) {
      window.clearTimeout(id);
    }
    stepTimersRef.current = [];
  }, []);

  // Trigger guided 4-step walkthrough ONLY once Deck 02 arrives in view
  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;

    const triggerEnter = () => setHasEntered(true);
    const state = el.getAttribute('data-deck-state');
    if (state === 'entered' || state === 'passed' || isStaticMotionPreferred()) {
      const id = window.setTimeout(triggerEnter, 0);
      return () => window.clearTimeout(id);
    }

    el.addEventListener('looma:deck-enter', triggerEnter, { once: true });
    return () => el.removeEventListener('looma:deck-enter', triggerEnter);
  }, []);

  // Strict causal sequence: 1) Prompt enters -> 2) Classifier tags intent -> 3) Policy gate selects model -> 4) Stream begins
  useEffect(() => {
    if (!hasEntered) return;
    clearStepTimers();

    if (isStaticMotionPreferred()) {
      const id = window.setTimeout(() => setActiveStep(4), 0);
      stepTimersRef.current = [id];
      return clearStepTimers;
    }

    // Wait briefly on first deck arrival so staggered nodes land before signal beam runs
    const baseDelay = runId === 0 && policyIdx === 0 ? 440 : 0;
    const t0 = window.setTimeout(() => setActiveStep(1), baseDelay);
    const t1 = window.setTimeout(() => setActiveStep(2), baseDelay + 850);
    const t2 = window.setTimeout(() => setActiveStep(3), baseDelay + 1750);
    const t3 = window.setTimeout(() => setActiveStep(4), baseDelay + 2650);
    stepTimersRef.current = [t0, t1, t2, t3];

    return clearStepTimers;
  }, [clearStepTimers, hasEntered, policyIdx, runId]);

  useEffect(() => {
    return () => {
      clearStepTimers();
      if (failoverTimerRef.current !== null) {
        window.clearTimeout(failoverTimerRef.current);
      }
    };
  }, [clearStepTimers]);

  const handleReplay = useCallback(() => {
    if (failoverTimerRef.current !== null) {
      window.clearTimeout(failoverTimerRef.current);
      failoverTimerRef.current = null;
    }
    setFailoverPhase('nominal');
    setRunId((r) => r + 1);
  }, []);

  const selectPolicy = useCallback((idx: number) => {
    if (failoverTimerRef.current !== null) {
      window.clearTimeout(failoverTimerRef.current);
      failoverTimerRef.current = null;
    }
    setPolicyIdx(idx);
    setFailoverPhase('nominal');
    setRunId((r) => r + 1);
  }, []);

  const handleSimulateFailover = useCallback(() => {
    if (failoverTimerRef.current !== null) {
      window.clearTimeout(failoverTimerRef.current);
      failoverTimerRef.current = null;
    }
    clearStepTimers();
    setActiveStep(4);

    if (failoverPhase === 'rerouted') {
      setFailoverPhase('nominal');
      setRunId((r) => r + 1);
      return;
    }

    if (isStaticMotionPreferred()) {
      setFailoverPhase('rerouted');
      return;
    }

    setFailoverPhase('fault');
    failoverTimerRef.current = window.setTimeout(() => {
      setFailoverPhase('rerouted');
      failoverTimerRef.current = null;
    }, 600);
  }, [clearStepTimers, failoverPhase]);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % POLICY_ROUTES.length;
      selectPolicy(next);
      tabRefs.current[next]?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + POLICY_ROUTES.length) % POLICY_ROUTES.length;
      selectPolicy(prev);
      tabRefs.current[prev]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectPolicy(0);
      tabRefs.current[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = POLICY_ROUTES.length - 1;
      selectPolicy(last);
      tabRefs.current[last]?.focus();
    }
  };

  const stepCaption =
    failoverPhase === 'fault'
      ? `Fault injected · HTTP 429 received before first token — switching thread to ${activePolicy.fallbackModel}…`
      : failoverPhase === 'rerouted'
        ? `Recovered in 600ms · Stream resumed on ${activePolicy.fallbackModel} without dropping context.`
        : activeStep === 1
          ? 'Step 1 of 4 · Prompt enters the router — inspecting task complexity and latency budget.'
          : activeStep === 2
            ? `Step 2 of 4 · Classifier (gemini-3.5-flash-lite) tags intent as "${activePolicy.intent}" inside a 2.5s cap.`
            : activeStep === 3
              ? `Step 3 of 4 · ${activePolicy.label} policy picks ${activePolicy.primaryModel} (${activePolicy.gateNote.toLowerCase()}) and arms ${activePolicy.fallbackModel}.`
              : `Step 4 of 4 · Streaming from ${activePolicy.primaryModel} (${activePolicy.latencyMs}ms TTFT) with pre-first-token failover armed.`;

  return (
    <section
      ref={sectionRef}
      id="route"
      data-deck-section="true"
      aria-labelledby="section-route-heading"
      className="relative z-10 scroll-mt-20 py-20 lg:py-28"
    >
      <div>
        <LoomDivider className="mb-10" />

        {/* Split Header Above Wide Horizontal Pipeline Rail */}
        <div className="grid items-end gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div data-readable="true">
            <IndexLabelDecode text="02 · ROUTE" />
            <h2
              id="section-route-heading"
              className="loom-line-mask mt-3 max-w-[20ch] text-balance text-3xl font-semibold tracking-[var(--tracking-heading)] leading-[1.08] text-[var(--text-primary)] sm:text-4xl"
            >
              <span className="loom-deck-headline">
                Every prompt finds its fastest, smartest path.
              </span>
            </h2>
          </div>

          <p
            data-readable="true"
            className="loom-deck-body max-w-[62ch] text-[15px] leading-[1.58] text-[var(--text-secondary)] lg:justify-self-end"
          >
            Looma&apos;s orchestrator classifies intent inside a 2.5s timeout
            with deterministic heuristic fallback, applies your Balanced,
            Fastest, Cheapest, or Privacy-First policy, and fails over before
            the first token on HTTP 429, 402, 5xx, or 12s stalls.
          </p>
        </div>

        {/* Full-Width Horizontal Pipeline Card */}
        <div
          data-weave-anchor="route"
          data-rim-card="true"
          className="loom-card-rim loom-deck-card mt-8 border border-[var(--border-strong)] bg-[var(--bg-surface)] p-4 sm:p-6"
        >
          {/* Control Bar: Policy Tabs + Replay + Simulate Failover */}
          <div className="flex flex-col gap-3 border-b border-[var(--border-hairline)] pb-4 md:flex-row md:items-center md:justify-between">
            <div
              role="tablist"
              aria-label="Orchestrator routing policies"
              className="flex flex-wrap items-center gap-1.5"
            >
              {POLICY_ROUTES.map((item, idx) => {
                const selected = idx === policyIdx;
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => selectPolicy(idx)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    data-testid={`route-policy-${item.id}`}
                    className={cn(
                      'inline-flex min-h-[36px] items-center rounded-[var(--radius-control)] border px-3 py-1 font-mono text-xs font-medium transition-colors',
                      selected
                        ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay route pipeline animation"
                data-testid="route-replay-btn"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 font-mono text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <RotateCcw className="size-3.5" />
                <span>Replay</span>
              </button>
              <button
                type="button"
                onClick={handleSimulateFailover}
                data-testid="route-simulate-failover"
                className={cn(
                  'loom-btn loom-btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-2 border px-3.5 font-mono text-xs font-semibold',
                  failoverPhase === 'fault'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-subtle)] text-[var(--accent-text)]'
                    : failoverPhase === 'rerouted'
                      ? 'border-[var(--status-live)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-primary)]'
                )}
              >
                {failoverPhase === 'rerouted' ? (
                  <>
                    <RotateCcw className="size-3.5 text-[var(--accent-text)]" />
                    <span>Reset Primary Path</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="size-3.5 text-[var(--accent-primary)]" />
                    <span>
                      {failoverPhase === 'fault'
                        ? 'Fault 429 — Rerouting…'
                        : 'Simulate Failover'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Concrete 1-Line Guided Step Explanation Caption */}
          <div
            data-testid="route-step-caption"
            data-active-step={activeStep}
            aria-live="polite"
            className="mt-4 flex items-center gap-2.5 rounded-[var(--radius-control)] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 font-mono text-xs text-[var(--text-primary)]"
          >
            <span
              aria-hidden="true"
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                failoverPhase === 'fault'
                  ? 'bg-[var(--accent-primary)]'
                  : activeStep === 4
                    ? 'bg-[var(--status-live)]'
                    : 'bg-[var(--accent-primary)]'
              )}
            />
            <span>{stepCaption}</span>
          </div>

          {/* Horizontal 4-Step Causal Pipeline Rail (75ms left->right node stagger + traveling vermilion signal beam) */}
          <div className="relative mt-4 grid gap-3 lg:grid-cols-[minmax(0,0.95fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1.25fr)] lg:items-center lg:gap-0">
            {/* Node 1: Prompt */}
            <div
              data-testid="route-node-1"
              data-step-active={activeStep === 1 ? 'true' : 'false'}
              style={{ ['--node-i' as string]: 0 }}
              className={cn(
                'loom-route-node min-w-0 rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-3.5',
                activeStep === 1
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>01 · Prompt</span>
                <Sparkles className="size-3.5 text-[var(--accent-primary)]" />
              </div>
              <p className="mt-2 text-[15px] font-medium leading-[1.45] text-[var(--text-primary)]">
                &ldquo;Design a resilient multi-tenant SSE stream.&rdquo;
              </p>
              <div className="mt-1.5 font-mono text-xs text-[var(--text-muted)]">
                {activeStep >= 2
                  ? `Intent: ${activePolicy.intent}`
                  : 'Inspecting prompt…'}
              </div>
            </div>

            {/* Hairline Signal Connector 1 (01 Prompt -> 02 Classifier) */}
            <div
              aria-hidden="true"
              className="relative hidden h-[2px] w-full overflow-hidden bg-[var(--border-hairline)] lg:block"
            >
              {activeStep >= 2 && (
                <>
                  <span className="absolute inset-0 bg-[var(--accent-primary)]/45" />
                  <span
                    key={`beam1-${runId}-${policyIdx}`}
                    className="loom-signal-beam absolute inset-y-0 left-0 w-full bg-[var(--accent-primary)]"
                  />
                </>
              )}
            </div>

            {/* Node 2: Classifier */}
            <div
              data-testid="route-node-2"
              data-step-active={activeStep === 2 ? 'true' : 'false'}
              style={{ ['--node-i' as string]: 1 }}
              className={cn(
                'loom-route-node min-w-0 rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-3.5',
                activeStep === 2
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>02 · Classifier</span>
                <Cpu className="size-3.5 text-[var(--accent-primary)]" />
              </div>
              <div
                title="gemini-3.5-flash-lite"
                className="mt-2 truncate whitespace-nowrap font-mono text-xs font-semibold text-[var(--text-primary)]"
              >
                gemini-3.5-flash-lite
              </div>
              <div className="mt-1.5 font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                {activeStep >= 2
                  ? `Tagged: ${activePolicy.intent}`
                  : 'Waiting for prompt…'}
              </div>
            </div>

            {/* Hairline Signal Connector 2 (02 Classifier -> 03 Policy Gate) */}
            <div
              aria-hidden="true"
              className="relative hidden h-[2px] w-full overflow-hidden bg-[var(--border-hairline)] lg:block"
            >
              {activeStep >= 3 && (
                <>
                  <span className="absolute inset-0 bg-[var(--accent-primary)]/45" />
                  <span
                    key={`beam2-${runId}-${policyIdx}`}
                    className="loom-signal-beam absolute inset-y-0 left-0 w-full bg-[var(--accent-primary)]"
                  />
                </>
              )}
            </div>

            {/* Node 3: Policy Gate */}
            <div
              data-testid="route-node-3"
              data-step-active={activeStep === 3 ? 'true' : 'false'}
              style={{ ['--node-i' as string]: 2 }}
              className={cn(
                'loom-route-node rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-3.5',
                activeStep === 3
                  ? 'border-[var(--accent-primary)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>03 · Policy Gate</span>
                <Shield className="size-3.5 text-[var(--accent-primary)]" />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {activePolicy.label}
                </span>
                <span className="font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                  {activePolicy.latencyMs}ms
                </span>
              </div>
              <div className="mt-1.5 font-mono text-xs text-[var(--text-secondary)]">
                {activePolicy.gateNote}
              </div>
            </div>

            {/* Hairline Signal Connector 3 (03 Policy Gate -> 04 Stream Target) */}
            <div
              aria-hidden="true"
              className="relative hidden h-[2px] w-full overflow-hidden bg-[var(--border-hairline)] lg:block"
            >
              {activeStep >= 4 && (
                <>
                  <span className="absolute inset-0 bg-[var(--accent-primary)]/45" />
                  <span
                    key={`beam3-${runId}-${policyIdx}-${failoverPhase}`}
                    className="loom-signal-beam absolute inset-y-0 left-0 w-full bg-[var(--accent-primary)]"
                  />
                </>
              )}
            </div>

            {/* Node 4: Execution Target + Failover Stack */}
            <div
              data-testid="route-node-4"
              data-step-active={activeStep === 4 ? 'true' : 'false'}
              style={{ ['--node-i' as string]: 3 }}
              className={cn(
                'loom-route-node min-w-0 space-y-2 rounded-[var(--radius-control)] border bg-[var(--bg-canvas)] p-3.5',
                activeStep === 4
                  ? 'border-[var(--border-strong)]'
                  : 'border-[var(--border-hairline)]'
              )}
            >
              <div className="flex items-center justify-between font-mono text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <span>04 · Stream Target</span>
                <Route className="size-3.5 text-[var(--accent-primary)]" />
              </div>

              {/* Primary Target */}
              <div
                data-testid="route-primary-node"
                className={cn(
                  'flex items-center justify-between gap-2 rounded border px-2.5 py-2 font-mono text-xs transition-colors',
                  activeStep === 4 && failoverPhase === 'nominal'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : failoverPhase !== 'nominal'
                      ? 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-muted)] line-through'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                )}
              >
                <span
                  title={activePolicy.primaryModel}
                  className="truncate whitespace-nowrap font-semibold"
                >
                  {activePolicy.primaryModel}
                </span>
                <span
                  className={cn(
                    'shrink-0 whitespace-nowrap font-semibold no-underline',
                    activeStep < 4
                      ? 'text-[var(--text-muted)]'
                      : failoverPhase === 'nominal'
                        ? 'text-[var(--status-live)]'
                        : 'text-[var(--accent-text)]'
                  )}
                >
                  {activeStep < 4
                    ? 'Pending'
                    : failoverPhase === 'nominal'
                      ? 'Streaming'
                      : failoverPhase === 'fault'
                        ? '429 Fault'
                        : 'Bypassed'}
                </span>
              </div>

              {/* Fallback Target */}
              <div
                data-testid="route-fallback-node"
                className={cn(
                  'flex items-center justify-between gap-2 rounded border px-2.5 py-2 font-mono text-xs transition-colors',
                  failoverPhase === 'rerouted'
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--text-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                )}
              >
                <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                  <ArrowRight className="size-3 shrink-0 text-[var(--accent-primary)]" />
                  <span
                    title={activePolicy.fallbackModel}
                    className="truncate whitespace-nowrap font-semibold"
                  >
                    {activePolicy.fallbackModel}
                  </span>
                </span>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-semibold',
                    failoverPhase === 'rerouted'
                      ? 'text-[var(--status-live)]'
                      : 'text-[var(--text-muted)]'
                  )}
                >
                  {failoverPhase === 'rerouted' ? (
                    <>
                      <Check className="size-3" />
                      <span>Rerouted</span>
                    </>
                  ) : (
                    <span>Standby</span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* Footer: Honest simulated note */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 font-mono text-xs">
            <span className="text-[var(--text-secondary)]">
              2.5s classifier cap · heuristic fallback · pre-token retry guard
            </span>
            <span className="text-[var(--text-muted)]">
              Simulated demo — no network, no keys
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
