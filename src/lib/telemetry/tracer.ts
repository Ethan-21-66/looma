import { randomBytes } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { after } from 'next/server';
import { estimateCostUsd } from '@/lib/ai/registry';
import { isSupabaseMockMode } from '@/lib/db/env';
import {
  insertRoutingLogAsync,
  recordUsageLedgerEntry,
} from '@/lib/db/queries';
import { resolveArizeEnv } from '@/lib/env';
import { resolveSentryDsn, scrubSensitiveString } from '@/lib/security/sentry-scrub';
import { logger } from './logger';

export interface ModelTraceSpan {
  userId: string;
  threadId?: string | null;
  policy?: string | null;
  requestedModelId: string;
  selectedModelId: string;
  provider?: string;
  reason?: string | null;
  ttftMs?: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  estimatedCostUsd: number;
  baselineCostUsd?: number;
  fallbackUsed?: boolean;
  requestId?: string;
  privacyMode?: boolean;
  orchestratorSource?: string;
  status: 'ok' | 'error';
  errorMessage?: string;
}

export interface NormalizedModelTraceSpan extends ModelTraceSpan {
  baselineCostUsd: number;
  ttftMs: number;
  cachedTokens: number;
  reasoningTokens: number;
  fallbackUsed: boolean;
  errorMessage?: string;
}

export interface TelemetryDeps {
  flushDb?: (span: NormalizedModelTraceSpan) => Promise<void>;
  sendArize?: (span: NormalizedModelTraceSpan) => Promise<void>;
  captureError?: (message: string, span: NormalizedModelTraceSpan) => void;
}

/**
 * Runs non-blocking post-response work via Next.js 16 `after()`,
 * falling back cleanly to `queueMicrotask` when executed outside a request scope (e.g. Vitest).
 */
export function scheduleAfter(task: () => void | Promise<void>): void {
  try {
    after(async () => {
      try {
        await task();
      } catch {
        // Non-blocking background tasks must never surface unhandled rejections
      }
    });
  } catch {
    queueMicrotask(() => {
      Promise.resolve()
        .then(() => task())
        .catch(() => {});
    });
  }
}

const BASELINE_MODEL_ID = 'gemini-4-hydrogen';
const mockRoutingLogsRing: NormalizedModelTraceSpan[] = [];
const MAX_MOCK_RING_ENTRIES = 500;

export function computeBaselineCostUsd(
  inputTokens: number,
  outputTokens: number
): number {
  const safeIn = Number.isFinite(inputTokens) ? Math.max(0, inputTokens) : 0;
  const safeOut = Number.isFinite(outputTokens) ? Math.max(0, outputTokens) : 0;
  return estimateCostUsd(BASELINE_MODEL_ID, safeIn, safeOut);
}

export function getMockRoutingLogsForTests(): NormalizedModelTraceSpan[] {
  return [...mockRoutingLogsRing];
}

export function clearMockRoutingLogsForTests(): void {
  mockRoutingLogsRing.length = 0;
}

function hasArizeConfig(): boolean {
  return Boolean(resolveArizeEnv());
}

async function defaultArizeExport(span: NormalizedModelTraceSpan): Promise<void> {
  const arize = resolveArizeEnv();
  if (!arize) return;
  const { apiKey, spaceId, endpoint } = arize;

  const endMs = Date.now();
  const clampedLatencyMs = Number.isFinite(span.latencyMs)
    ? Math.max(0, Math.round(span.latencyMs))
    : 0;
  const startMs = Math.max(0, endMs - clampedLatencyMs);
  const nowNs = `${endMs}000000`;
  const startNs = `${startMs}000000`;
  const traceId = randomBytes(16).toString('hex');
  const spanId = randomBytes(8).toString('hex');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      api_key: apiKey,
      space_id: spaceId,
    },
    body: JSON.stringify({
      resourceSpans: [
        {
          resource: {
            attributes: [
              { key: 'service.name', value: { stringValue: 'looma-workspace' } },
            ],
          },
          scopeSpans: [
            {
              spans: [
                {
                  traceId,
                  spanId,
                  name: `looma.llm.${span.selectedModelId}`,
                  kind: 3,
                  startTimeUnixNano: startNs,
                  endTimeUnixNano: nowNs,
                  status: {
                    code: span.status === 'error' ? 2 : 1,
                    ...(span.errorMessage ? { message: span.errorMessage } : {}),
                  },
                  attributes: [
                    { key: 'llm.model_name', value: { stringValue: span.selectedModelId } },
                    { key: 'llm.requested_model', value: { stringValue: span.requestedModelId } },
                    { key: 'llm.provider', value: { stringValue: span.provider ?? 'unknown' } },
                    { key: 'llm.token_count.prompt', value: { intValue: String(span.inputTokens) } },
                    { key: 'llm.token_count.completion', value: { intValue: String(span.outputTokens) } },
                    { key: 'llm.token_count.cached', value: { intValue: String(span.cachedTokens) } },
                    { key: 'llm.token_count.reasoning', value: { intValue: String(span.reasoningTokens) } },
                    { key: 'looma.ttft_ms', value: { intValue: String(span.ttftMs) } },
                    { key: 'looma.estimated_cost_usd', value: { doubleValue: span.estimatedCostUsd } },
                    { key: 'looma.policy', value: { stringValue: span.policy ?? 'direct' } },
                    { key: 'looma.fallback_used', value: { boolValue: span.fallbackUsed } },
                    { key: 'looma.status', value: { stringValue: span.status } },
                    ...(span.requestId
                      ? [{ key: 'looma.request_id', value: { stringValue: span.requestId } }]
                      : []),
                  ],
                },
              ],
            },
          ],
        },
      ],
    }),
    signal: AbortSignal.timeout(3000),
  });

  if (!res.ok) {
    throw new Error(`Arize OTLP export rejected: HTTP ${res.status}`);
  }
}

async function defaultFlushDb(span: NormalizedModelTraceSpan): Promise<void> {
  await Promise.all([
    insertRoutingLogAsync({
      userId: span.userId,
      threadId: span.threadId ?? null,
      policy: span.policy ?? null,
      selectedModel: span.selectedModelId,
      reason: span.reason ?? span.errorMessage ?? null,
      orchestratorSource:
        span.orchestratorSource === 'llm' || span.orchestratorSource === 'heuristic'
          ? span.orchestratorSource
          : null,
      ttftMs: span.ttftMs,
      latencyMs: Math.max(0, Math.round(span.latencyMs)),
      inputTokens: Math.max(0, Math.round(span.inputTokens)),
      outputTokens: Math.max(0, Math.round(span.outputTokens)),
      cachedTokens: span.cachedTokens,
      reasoningTokens: span.reasoningTokens,
      estimatedCostUsd: span.estimatedCostUsd,
      baselineCostUsd: span.baselineCostUsd,
      fallbackUsed: span.fallbackUsed,
      requestId: span.requestId ?? null,
    }),
    span.status === 'ok'
      ? recordUsageLedgerEntry({
          userId: span.userId,
          threadId: span.threadId ?? null,
          provider: span.provider ?? 'unknown',
          modelId: span.selectedModelId,
          requestId: span.requestId ?? null,
          inputTokens: span.inputTokens,
          outputTokens: span.outputTokens,
          cachedTokens: span.cachedTokens,
          reasoningTokens: span.reasoningTokens,
          costUsd: span.estimatedCostUsd,
        })
      : Promise.resolve(),
  ]);

  if (isSupabaseMockMode()) {
    if (mockRoutingLogsRing.length >= MAX_MOCK_RING_ENTRIES) {
      mockRoutingLogsRing.shift();
    }
    mockRoutingLogsRing.push(span);
  }
}

function defaultCaptureError(
  message: string,
  span: NormalizedModelTraceSpan
): void {
  if (!resolveSentryDsn()) return;
  Sentry.captureMessage(message, {
    level: 'error',
    tags: {
      model: span.selectedModelId,
      provider: span.provider ?? 'unknown',
      ...(span.requestId ? { requestId: span.requestId } : {}),
    },
    extra: {
      latencyMs: span.latencyMs,
      ttftMs: span.ttftMs,
      policy: span.policy ?? 'direct',
      fallbackUsed: span.fallbackUsed,
      requestId: span.requestId,
    },
  });
}

/**
 * Emits non-blocking model call telemetry after or around execution.
 * Exports to Arize AX OTLP when configured, otherwise persists compact metrics
 * to Supabase `routing_logs` via Next.js 16 `after()` without blocking SSE streams.
 */
export function recordModelCallTrace(
  span: ModelTraceSpan,
  deps?: TelemetryDeps
): void {
  const normalized: NormalizedModelTraceSpan = {
    ...span,
    ttftMs:
      typeof span.ttftMs === 'number' && Number.isFinite(span.ttftMs)
        ? Math.max(0, Math.round(span.ttftMs))
        : 0,
    cachedTokens:
      typeof span.cachedTokens === 'number' && Number.isFinite(span.cachedTokens)
        ? Math.max(0, Math.round(span.cachedTokens))
        : 0,
    reasoningTokens:
      typeof span.reasoningTokens === 'number' && Number.isFinite(span.reasoningTokens)
        ? Math.max(0, Math.round(span.reasoningTokens))
        : 0,
    fallbackUsed: Boolean(span.fallbackUsed),
    reason: span.reason ? scrubSensitiveString(span.reason) : span.reason,
    baselineCostUsd:
      typeof span.baselineCostUsd === 'number' && Number.isFinite(span.baselineCostUsd)
        ? span.baselineCostUsd
        : computeBaselineCostUsd(span.inputTokens, span.outputTokens),
    errorMessage: span.errorMessage
      ? scrubSensitiveString(span.errorMessage)
      : undefined,
  };

  logger[normalized.status === 'error' ? 'warn' : 'info']('llm.model_trace', {
    requestId: normalized.requestId,
    userId: normalized.userId,
    provider: normalized.provider,
    model: normalized.selectedModelId,
    requestedModel: normalized.requestedModelId,
    ttftMs: normalized.ttftMs,
    latencyMs: Math.max(0, Math.round(normalized.latencyMs)),
    inputTokens: Math.max(0, Math.round(normalized.inputTokens)),
    outputTokens: Math.max(0, Math.round(normalized.outputTokens)),
    cachedTokens: normalized.cachedTokens,
    reasoningTokens: normalized.reasoningTokens,
    costUsd: normalized.estimatedCostUsd,
    fallbackUsed: normalized.fallbackUsed,
    policy: normalized.policy ?? 'direct',
    orchestratorSource: normalized.orchestratorSource,
    privacyMode: Boolean(normalized.privacyMode),
    status: normalized.status,
    errorMessage: normalized.errorMessage,
  });

  if (normalized.status === 'error' && normalized.errorMessage) {
    try {
      const cap = deps?.captureError ?? defaultCaptureError;
      cap(normalized.errorMessage, normalized);
    } catch {
      // Telemetry failures never interrupt user responses
    }
  }

  const flushDb = deps?.flushDb ?? defaultFlushDb;
  const sendArize = deps?.sendArize ?? defaultArizeExport;

  scheduleAfter(async () => {
    try {
      await flushDb(normalized);
    } catch {
      // DB telemetry write failure must never block or skip Arize trace flush
    }
    if (hasArizeConfig()) {
      try {
        await sendArize(normalized);
      } catch {
        // Arize OTLP export failure must remain non-fatal
      }
    }
  });
}
