import { randomBytes } from 'node:crypto';
import * as Sentry from '@sentry/nextjs';
import { estimateCostUsd } from '@/lib/ai/registry';
import { isSupabaseMockMode } from '@/lib/db/env';
import { insertRoutingLogAsync } from '@/lib/db/queries';
import { resolveSentryDsn, scrubSensitiveString } from '@/lib/security/sentry-scrub';

export interface ModelTraceSpan {
  userId: string;
  threadId?: string | null;
  policy?: string | null;
  requestedModelId: string;
  selectedModelId: string;
  provider?: string;
  reason?: string | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  baselineCostUsd?: number;
  status: 'ok' | 'error';
  errorMessage?: string;
}

export interface NormalizedModelTraceSpan extends ModelTraceSpan {
  baselineCostUsd: number;
  errorMessage?: string;
}

export interface TelemetryDeps {
  flushDb?: (span: NormalizedModelTraceSpan) => Promise<void>;
  sendArize?: (span: NormalizedModelTraceSpan) => Promise<void>;
  captureError?: (message: string, span: NormalizedModelTraceSpan) => void;
}

const BASELINE_MODEL_ID = 'claude-opus-5-5';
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
  return Boolean(
    process.env.ARIZE_API_KEY?.trim() && process.env.ARIZE_SPACE_ID?.trim()
  );
}

async function defaultArizeExport(span: NormalizedModelTraceSpan): Promise<void> {
  const apiKey = process.env.ARIZE_API_KEY?.trim();
  const spaceId = process.env.ARIZE_SPACE_ID?.trim();
  if (!apiKey || !spaceId) return;

  const endpoint =
    process.env.ARIZE_OTLP_ENDPOINT?.trim() ||
    'https://otlp.arize.com/v1/traces';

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
                    { key: 'llm.token_count.prompt', value: { intValue: String(span.inputTokens) } },
                    { key: 'llm.token_count.completion', value: { intValue: String(span.outputTokens) } },
                    { key: 'looma.estimated_cost_usd', value: { doubleValue: span.estimatedCostUsd } },
                    { key: 'looma.policy', value: { stringValue: span.policy ?? 'direct' } },
                    { key: 'looma.status', value: { stringValue: span.status } },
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
  await insertRoutingLogAsync({
    userId: span.userId,
    threadId: span.threadId ?? null,
    policy: span.policy ?? null,
    selectedModel: span.selectedModelId,
    reason: span.reason ?? span.errorMessage ?? null,
    latencyMs: Math.max(0, Math.round(span.latencyMs)),
    inputTokens: Math.max(0, Math.round(span.inputTokens)),
    outputTokens: Math.max(0, Math.round(span.outputTokens)),
    estimatedCostUsd: span.estimatedCostUsd,
    baselineCostUsd: span.baselineCostUsd,
  });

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
    },
    extra: {
      latencyMs: span.latencyMs,
      policy: span.policy ?? 'direct',
    },
  });
}

/**
 * Emits non-blocking model call telemetry after or around execution.
 * Exports to Arize AX OTLP when configured, otherwise persists compact metrics
 * to Supabase `routing_logs` in the background without blocking SSE streams.
 */
export function recordModelCallTrace(
  span: ModelTraceSpan,
  deps?: TelemetryDeps
): void {
  const normalized: NormalizedModelTraceSpan = {
    ...span,
    reason: span.reason ? scrubSensitiveString(span.reason) : span.reason,
    baselineCostUsd:
      typeof span.baselineCostUsd === 'number' && Number.isFinite(span.baselineCostUsd)
        ? span.baselineCostUsd
        : computeBaselineCostUsd(span.inputTokens, span.outputTokens),
    errorMessage: span.errorMessage
      ? scrubSensitiveString(span.errorMessage)
      : undefined,
  };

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

  queueMicrotask(() => {
    void flushDb(normalized).catch(() => {});
    if (hasArizeConfig()) {
      void sendArize(normalized).catch(() => {});
    }
  });
}
