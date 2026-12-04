import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearMockRoutingLogsForTests,
  computeBaselineCostUsd,
  getMockRoutingLogsForTests,
  recordModelCallTrace,
} from '@/lib/telemetry/tracer';

describe('telemetry/tracer', () => {
  afterEach(() => {
    clearMockRoutingLogsForTests();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('records compact latency, token, and cost metrics asynchronously without throwing', async () => {
    const dbSpy = vi.fn().mockResolvedValue(undefined);
    const arizeSpy = vi.fn().mockResolvedValue(undefined);

    recordModelCallTrace(
      {
        userId: 'user_1',
        threadId: 'thread_1',
        policy: 'best_quality',
        requestedModelId: 'auto',
        selectedModelId: 'gemini-3.8-flash',
        reason: 'Fast agentic velocity',
        latencyMs: 142,
        inputTokens: 400,
        outputTokens: 600,
        estimatedCostUsd: 0.00042,
        status: 'ok',
      },
      { flushDb: dbSpy, sendArize: arizeSpy }
    );

    await new Promise((r) => setTimeout(r, 10));

    expect(dbSpy).toHaveBeenCalledTimes(1);
    const recorded = dbSpy.mock.calls[0]?.[0];
    expect(recorded).toMatchObject({
      userId: 'user_1',
      threadId: 'thread_1',
      policy: 'best_quality',
      selectedModelId: 'gemini-3.8-flash',
      latencyMs: 142,
      inputTokens: 400,
      outputTokens: 600,
    });
    expect(recorded.baselineCostUsd).toBeGreaterThan(recorded.estimatedCostUsd);
    // Arize exporter stays dormant unless ARIZE_API_KEY & ARIZE_SPACE_ID exist
    expect(arizeSpy).not.toHaveBeenCalled();
  });

  it('scrubs API secrets from error messages and survives sink failures silently', async () => {
    const failingDb = vi.fn().mockRejectedValue(new Error('relation routing_logs does not exist'));
    const sentrySpy = vi.fn();

    recordModelCallTrace(
      {
        userId: 'user_2',
        threadId: 'thread_2',
        policy: 'fastest',
        requestedModelId: 'gemini-4-hydrogen',
        selectedModelId: 'gemini-4-hydrogen',
        reason: 'Provider error AIzaSyReasonLeak123456',
        latencyMs: 88,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
        status: 'error',
        errorMessage: 'Unauthorized Bearer secret-tok AIzaSyTestKeyValue123456 sk-ant-secret999',
      },
      { flushDb: failingDb, captureError: sentrySpy }
    );

    await new Promise((r) => setTimeout(r, 10));

    expect(failingDb).toHaveBeenCalledTimes(1);
    const logged = failingDb.mock.calls[0]?.[0];
    expect(logged.reason).not.toContain('AIzaSyReasonLeak123456');
    expect(logged.errorMessage).not.toContain('AIzaSyTestKeyValue123456');
    expect(logged.errorMessage).not.toContain('sk-ant-secret999');
    expect(logged.errorMessage).not.toContain('secret-tok');
    expect(sentrySpy).toHaveBeenCalledTimes(1);
    expect(String(sentrySpy.mock.calls[0]?.[0])).not.toContain('AIzaSyTestKeyValue123456');
  });

  it('sends Arize OTLP traces with api_key/space_id headers and valid trace/span IDs', async () => {
    vi.stubEnv('ARIZE_API_KEY', 'arize-test-key');
    vi.stubEnv('ARIZE_SPACE_ID', 'space-123');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));
    const dbSpy = vi.fn().mockResolvedValue(undefined);

    recordModelCallTrace(
      {
        userId: 'user_otlp',
        threadId: 'thread_otlp',
        policy: 'cheapest',
        requestedModelId: 'auto',
        selectedModelId: 'gemini-3.5-flash-lite',
        reason: 'Cheapest route',
        latencyMs: 42,
        inputTokens: 100,
        outputTokens: 200,
        estimatedCostUsd: 0.0001,
        status: 'ok',
      },
      { flushDb: dbSpy }
    );

    await new Promise((r) => setTimeout(r, 10));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    expect((init?.headers as Record<string, string>)?.api_key).toBe('arize-test-key');
    expect((init?.headers as Record<string, string>)?.space_id).toBe('space-123');
    const parsedBody = JSON.parse(String(init?.body ?? '{}'));
    const span = parsedBody.resourceSpans[0].scopeSpans[0].spans[0];
    expect(span.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(span.spanId).toMatch(/^[0-9a-f]{16}$/);
  });

  it('exports trace span to Arize AX when env credentials are configured and computes baseline cost', async () => {
    vi.stubEnv('ARIZE_API_KEY', 'arize-test-key');
    vi.stubEnv('ARIZE_SPACE_ID', 'space-123');

    const arizeSpy = vi.fn().mockResolvedValue(undefined);
    const dbSpy = vi.fn().mockResolvedValue(undefined);

    expect(computeBaselineCostUsd(1000, 1000)).toBeGreaterThan(0);

    recordModelCallTrace(
      {
        userId: 'user_arize',
        threadId: 'thread_arize',
        policy: 'cheapest',
        requestedModelId: 'auto',
        selectedModelId: 'gemini-3.5-flash-lite',
        reason: 'Cheapest route',
        latencyMs: 95,
        inputTokens: 1000,
        outputTokens: 1000,
        estimatedCostUsd: 0.00038,
        status: 'ok',
      },
      { flushDb: dbSpy, sendArize: arizeSpy }
    );

    await new Promise((r) => setTimeout(r, 10));

    expect(arizeSpy).toHaveBeenCalledTimes(1);
    expect(dbSpy).toHaveBeenCalledTimes(1);
    expect(getMockRoutingLogsForTests()).toHaveLength(0);
  });
});
