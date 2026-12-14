import type { JudgeModelScore } from '@/types/ai';
import type { ArenaEvalRow, Json, RoutingLogRow } from '@/types/database';
import { isSupabaseMockMode } from '../env';
import { createAdminSupabaseClient } from '../supabase-admin';
import { getUserProfilePreferences } from './profile';
import { mockDb, UUID_REGEX } from './shared';

const {
  threads: mockThreads,
  messages: mockMessages,
  arenaEvals: mockArenaEvals,
  routingLogRows: mockRoutingLogRows,
  usageLedgerRows: mockUsageLedgerRows,
} = mockDb;

const ARENA_EVAL_COLUMNS =
  'id, user_id, thread_id, compare_group_id, blind_mode, winner_model, judge_model, judge_scores, notes, lineup_name, models, created_at';
const ROUTING_LOG_COLUMNS =
  'id, user_id, thread_id, policy, selected_model, reason, latency_ms, input_tokens, output_tokens, estimated_cost_usd, baseline_cost_usd, created_at';
const ROUTING_LOG_COLUMNS_V2 =
  'id, user_id, thread_id, policy, selected_model, reason, orchestrator_source, latency_ms, input_tokens, output_tokens, estimated_cost_usd, baseline_cost_usd, created_at';

export async function insertRoutingLogAsync(params: {
  userId: string;
  threadId?: string | null;
  policy?: string | null;
  selectedModel: string;
  reason?: string | null;
  orchestratorSource?: 'llm' | 'heuristic' | null;
  ttftMs?: number | null;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  estimatedCostUsd: number;
  baselineCostUsd: number;
  fallbackUsed?: boolean;
  requestId?: string | null;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  const safeThreadId =
    params.threadId && UUID_REGEX.test(params.threadId)
      ? params.threadId
      : null;

  if (!admin || isSupabaseMockMode()) {
    const existing = mockRoutingLogRows.get(params.userId) ?? [];
    mockRoutingLogRows.set(params.userId, [
      {
        id: crypto.randomUUID(),
        user_id: params.userId,
        thread_id: safeThreadId,
        policy: params.policy ?? null,
        selected_model: params.selectedModel,
        reason: params.reason ?? null,
        orchestrator_source: params.orchestratorSource ?? null,
        ttft_ms: params.ttftMs ?? null,
        latency_ms: params.latencyMs,
        input_tokens: params.inputTokens,
        output_tokens: params.outputTokens,
        cached_tokens: params.cachedTokens ?? 0,
        reasoning_tokens: params.reasoningTokens ?? 0,
        estimated_cost_usd: params.estimatedCostUsd,
        baseline_cost_usd: params.baselineCostUsd,
        fallback_used: Boolean(params.fallbackUsed),
        request_id: params.requestId ?? null,
        created_at: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 100));
    return;
  }

  try {
    const { error } = await admin.from('routing_logs').insert({
      user_id: params.userId,
      thread_id: safeThreadId,
      policy: params.policy ?? null,
      selected_model: params.selectedModel,
      reason: params.reason ?? null,
      orchestrator_source: params.orchestratorSource ?? null,
      ttft_ms: params.ttftMs ?? null,
      latency_ms: params.latencyMs,
      input_tokens: params.inputTokens,
      output_tokens: params.outputTokens,
      cached_tokens: params.cachedTokens ?? 0,
      reasoning_tokens: params.reasoningTokens ?? 0,
      estimated_cost_usd: params.estimatedCostUsd,
      baseline_cost_usd: params.baselineCostUsd,
      fallback_used: Boolean(params.fallbackUsed),
      request_id: params.requestId ?? null,
    });
    if (error) {
      // Fall back cleanly if remote schema is pre-0010 / pre-0008
      await admin.from('routing_logs').insert({
        user_id: params.userId,
        thread_id: safeThreadId,
        policy: params.policy ?? null,
        selected_model: params.selectedModel,
        reason: params.reason ?? null,
        latency_ms: params.latencyMs,
        input_tokens: params.inputTokens,
        output_tokens: params.outputTokens,
        estimated_cost_usd: params.estimatedCostUsd,
        baseline_cost_usd: params.baselineCostUsd,
      });
    }
  } catch {
    // Non-blocking background metric write
  }
}

export async function recordUsageLedgerEntry(params: {
  userId: string;
  threadId?: string | null;
  messageId?: string | null;
  provider: string;
  modelId: string;
  requestId?: string | null;
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
  costUsd: number;
}): Promise<void> {
  const admin = createAdminSupabaseClient();
  const safeThreadId =
    params.threadId && UUID_REGEX.test(params.threadId) ? params.threadId : null;
  const safeMessageId =
    params.messageId && UUID_REGEX.test(params.messageId) ? params.messageId : null;

  if (!admin || isSupabaseMockMode()) {
    const existing = mockUsageLedgerRows.get(params.userId) ?? [];
    if (
      params.requestId &&
      existing.some(
        (r) => r.request_id === params.requestId && r.model_id === params.modelId
      )
    ) {
      return;
    }
    mockUsageLedgerRows.set(params.userId, [
      {
        id: crypto.randomUUID(),
        user_id: params.userId,
        thread_id: safeThreadId,
        message_id: safeMessageId,
        provider: params.provider,
        model_id: params.modelId,
        request_id: params.requestId ?? null,
        input_tokens: Math.max(0, Math.round(params.inputTokens)),
        output_tokens: Math.max(0, Math.round(params.outputTokens)),
        cached_tokens: Math.max(0, Math.round(params.cachedTokens ?? 0)),
        reasoning_tokens: Math.max(0, Math.round(params.reasoningTokens ?? 0)),
        cost_usd: Math.max(0, params.costUsd),
        created_at: new Date().toISOString(),
      },
      ...existing,
    ].slice(0, 500));
    return;
  }

  try {
    await admin.rpc('record_usage_ledger_atomic', {
      p_user_id: params.userId,
      p_thread_id: safeThreadId,
      p_message_id: safeMessageId,
      p_provider: params.provider,
      p_model_id: params.modelId,
      p_request_id: params.requestId ?? null,
      p_input_tokens: Math.max(0, Math.round(params.inputTokens)),
      p_output_tokens: Math.max(0, Math.round(params.outputTokens)),
      p_cached_tokens: Math.max(0, Math.round(params.cachedTokens ?? 0)),
      p_reasoning_tokens: Math.max(0, Math.round(params.reasoningTokens ?? 0)),
      p_cost_usd: Math.max(0, params.costUsd),
    });
  } catch {
    // Non-blocking background metric write
  }
}

export async function listRoutingLogs(
  userId: string,
  limit = 50
): Promise<RoutingLogRow[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return (mockRoutingLogRows.get(userId) ?? []).slice(0, safeLimit);
  }
  try {
    const { data, error } = await admin
      .from('routing_logs')
      .select(ROUTING_LOG_COLUMNS_V2)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    if (!error) {
      return (data ?? []) as RoutingLogRow[];
    }
    const legacy = await admin
      .from('routing_logs')
      .select(ROUTING_LOG_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    return legacy.data ?? [];
  } catch {
    return [];
  }
}

export async function saveArenaEval(params: {
  userId: string;
  threadId?: string | null;
  compareGroupId?: string | null;
  blindMode?: boolean;
  winnerModel?: string | null;
  judgeModel?: string | null;
  judgeScores?: JudgeModelScore[];
  notes?: string | null;
  lineupName?: string | null;
  models?: string[];
}): Promise<ArenaEvalRow> {
  const now = new Date().toISOString();
  const admin = createAdminSupabaseClient();
  const safeThreadId =
    params.threadId && UUID_REGEX.test(params.threadId) ? params.threadId : null;
  const safeCompareGroupId =
    params.compareGroupId && UUID_REGEX.test(params.compareGroupId)
      ? params.compareGroupId
      : null;

  if (!admin || isSupabaseMockMode()) {
    const row: ArenaEvalRow = {
      id: crypto.randomUUID(),
      user_id: params.userId,
      thread_id: safeThreadId,
      compare_group_id: params.compareGroupId ?? null,
      blind_mode: Boolean(params.blindMode),
      winner_model: params.winnerModel ?? null,
      judge_model: params.judgeModel ?? null,
      judge_scores: (params.judgeScores ?? []) as unknown as Json,
      notes: params.notes ?? null,
      lineup_name: params.lineupName ?? null,
      models: params.models ?? [],
      created_at: now,
    };
    const existing = mockArenaEvals.get(params.userId) ?? [];
    mockArenaEvals.set(params.userId, [row, ...existing].slice(0, 100));
    return row;
  }

  const { data, error } = await admin
    .from('arena_evals')
    .insert({
      user_id: params.userId,
      thread_id: safeThreadId,
      compare_group_id: safeCompareGroupId,
      blind_mode: Boolean(params.blindMode),
      winner_model: params.winnerModel ?? null,
      judge_model: params.judgeModel ?? null,
      judge_scores: (params.judgeScores ?? []) as unknown as Json,
      notes: params.notes ?? null,
      lineup_name: params.lineupName ?? null,
      models: params.models ?? [],
    })
    .select(ARENA_EVAL_COLUMNS)
    .single();

  if (error || !data) {
    throw new Error(`Failed to persist arena eval: ${error?.message ?? 'unknown'}`);
  }
  return data;
}

export async function listArenaEvals(
  userId: string,
  limit = 50
): Promise<ArenaEvalRow[]> {
  const safeLimit = Math.min(100, Math.max(1, limit));
  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    return (mockArenaEvals.get(userId) ?? []).slice(0, safeLimit);
  }
  try {
    const { data } = await admin
      .from('arena_evals')
      .select(ARENA_EVAL_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(safeLimit);
    return data ?? [];
  } catch {
    return [];
  }
}

export interface ServerUsageAnalytics {
  dailySpendUsd: number;
  monthlySpendUsd: number;
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  autoRouteSavingsUsd: number;
  topModels: Array<{
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    costUsd: number;
  }>;
  spendByWorkspace: Array<{
    workspaceId: string;
    costUsd: number;
  }>;
}

export async function getUserUsageAnalytics(
  userId: string
): Promise<ServerUsageAnalytics> {
  const nowIso = new Date().toISOString();
  const todayKey = nowIso.slice(0, 10);
  const monthKey = nowIso.slice(0, 7);

  let messagesRows: Array<{
    thread_id: string;
    model_id: string | null;
    token_usage: Json | null;
    cost_usd?: number | null;
    created_at: string;
  }> = [];
  let routingRows: RoutingLogRow[] = [];
  let threadWorkspaceRows: Array<{ id: string; workspace_id: string | null }> =
    [];

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    messagesRows = Array.from(mockMessages.values())
      .flat()
      .filter((m) => m.user_id === userId && m.role === 'assistant');
    routingRows = mockRoutingLogRows.get(userId) ?? [];
    threadWorkspaceRows = Array.from(mockThreads.values())
      .filter((t) => t.user_id === userId)
      .map((t) => ({ id: t.id, workspace_id: t.workspace_id }));
  } else {
    const [msgRes, routeRes, thrRes] = await Promise.all([
      admin
        .from('messages')
        .select('thread_id, model_id, token_usage, cost_usd, created_at')
        .eq('user_id', userId)
        .eq('role', 'assistant')
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('routing_logs')
        .select(ROUTING_LOG_COLUMNS)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(500),
      admin
        .from('threads')
        .select('id, workspace_id')
        .eq('user_id', userId)
        .limit(500),
    ]);
    messagesRows = msgRes.data ?? [];
    routingRows = routeRes.data ?? [];
    threadWorkspaceRows = thrRes.data ?? [];
  }

  const wsByThread = new Map<string, string>();
  for (const t of threadWorkspaceRows) {
    if (t.workspace_id) wsByThread.set(t.id, t.workspace_id);
  }

  let dailySpendUsd = 0;
  let monthlySpendUsd = 0;
  let totalCostUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;

  const byModel = new Map<
    string,
    {
      modelId: string;
      inputTokens: number;
      outputTokens: number;
      cachedTokens: number;
      costUsd: number;
    }
  >();
  const byWorkspace = new Map<string, number>();

  for (const row of messagesRows) {
    const usage =
      row.token_usage && typeof row.token_usage === 'object'
        ? (row.token_usage as {
            promptTokens?: number;
            completionTokens?: number;
            cachedTokens?: number;
            estimatedCostUsd?: number;
          })
        : null;
    const inTok = Number(usage?.promptTokens ?? 0) || 0;
    const outTok = Number(usage?.completionTokens ?? 0) || 0;
    const cacheTok = Number(usage?.cachedTokens ?? 0) || 0;
    const cost =
      Number(row.cost_usd ?? usage?.estimatedCostUsd ?? 0) || 0;

    inputTokens += inTok;
    outputTokens += outTok;
    cachedTokens += cacheTok;
    totalCostUsd += cost;

    const day = row.created_at.slice(0, 10);
    if (day === todayKey) dailySpendUsd += cost;
    if (day.slice(0, 7) === monthKey) monthlySpendUsd += cost;

    const modelKey = row.model_id ?? 'unknown';
    const existingModel = byModel.get(modelKey) ?? {
      modelId: modelKey,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      costUsd: 0,
    };
    existingModel.inputTokens += inTok;
    existingModel.outputTokens += outTok;
    existingModel.cachedTokens += cacheTok;
    existingModel.costUsd += cost;
    byModel.set(modelKey, existingModel);

    const wsId = wsByThread.get(row.thread_id) ?? 'default';
    byWorkspace.set(wsId, (byWorkspace.get(wsId) ?? 0) + cost);
  }

  let autoRouteSavingsUsd = 0;
  for (const r of routingRows) {
    const saved = Math.max(
      0,
      (Number(r.baseline_cost_usd) || 0) - (Number(r.estimated_cost_usd) || 0)
    );
    autoRouteSavingsUsd += saved;
  }

  return {
    dailySpendUsd,
    monthlySpendUsd,
    totalCostUsd,
    inputTokens,
    outputTokens,
    cachedTokens,
    autoRouteSavingsUsd,
    topModels: Array.from(byModel.values()).sort(
      (a, b) =>
        b.costUsd - a.costUsd ||
        b.inputTokens + b.outputTokens - (a.inputTokens + a.outputTokens)
    ),
    spendByWorkspace: Array.from(byWorkspace.entries()).map(
      ([workspaceId, costUsd]) => ({ workspaceId, costUsd })
    ),
  };
}

export interface BudgetLimitCheckResult {
  allowed: boolean;
  exceededPeriod?: 'daily' | 'monthly';
  dailySpendUsd: number;
  monthlySpendUsd: number;
  dailyCapUsd: number | null;
  monthlyCapUsd: number | null;
}

export async function checkUserBudgetLimit(
  userId: string
): Promise<BudgetLimitCheckResult> {
  const prefs = await getUserProfilePreferences(userId);
  const dailyCapUsd = prefs.dailyBudgetCapUsd;
  const monthlyCapUsd = prefs.budgetCapUsd;

  if (dailyCapUsd == null && monthlyCapUsd == null) {
    return {
      allowed: true,
      dailySpendUsd: 0,
      monthlySpendUsd: 0,
      dailyCapUsd: null,
      monthlyCapUsd: null,
    };
  }

  const nowIso = new Date().toISOString();
  const todayKey = nowIso.slice(0, 10);
  const dayStartIso = `${todayKey}T00:00:00.000Z`;
  const monthPrefix = nowIso.slice(0, 7);
  const monthStartIso = `${monthPrefix}-01T00:00:00.000Z`;

  let ledgerDaily = 0;
  let ledgerMonthly = 0;
  let msgDaily = 0;
  let msgMonthly = 0;

  const admin = createAdminSupabaseClient();
  if (!admin || isSupabaseMockMode()) {
    for (const row of mockUsageLedgerRows.get(userId) ?? []) {
      const cost = Math.max(0, Number(row.cost_usd ?? 0) || 0);
      const day = row.created_at.slice(0, 10);
      if (day === todayKey) ledgerDaily += cost;
      if (day.slice(0, 7) === monthPrefix) ledgerMonthly += cost;
    }
    for (const row of Array.from(mockMessages.values()).flat()) {
      if (row.user_id !== userId || row.role !== 'assistant') continue;
      const usage =
        row.token_usage && typeof row.token_usage === 'object'
          ? (row.token_usage as { estimatedCostUsd?: number })
          : null;
      const cost = Math.max(
        0,
        Number(row.cost_usd ?? usage?.estimatedCostUsd ?? 0) || 0
      );
      const day = row.created_at.slice(0, 10);
      if (day === todayKey) msgDaily += cost;
      if (day.slice(0, 7) === monthPrefix) msgMonthly += cost;
    }
  } else {
    try {
      const rpcRes = await admin.rpc('get_user_monthly_and_daily_spend', {
        p_user_id: userId,
        p_month_start: monthStartIso,
        p_day_start: dayStartIso,
      });
      const rpcRow = Array.isArray(rpcRes.data) ? rpcRes.data[0] : null;
      if (!rpcRes.error && rpcRow) {
        ledgerDaily = Math.max(0, Number(rpcRow.daily_spend_usd ?? 0) || 0);
        ledgerMonthly = Math.max(0, Number(rpcRow.monthly_spend_usd ?? 0) || 0);
      } else {
        // Fallback if migration 0014 RPC is not yet deployed
        const [ledgerRes, msgRes] = await Promise.all([
          admin
            .from('usage_ledger')
            .select('cost_usd, created_at')
            .eq('user_id', userId)
            .gte('created_at', monthStartIso)
            .limit(1000),
          admin
            .from('messages')
            .select('cost_usd, token_usage, created_at')
            .eq('user_id', userId)
            .eq('role', 'assistant')
            .gte('created_at', monthStartIso)
            .limit(1000),
        ]);

        for (const row of ledgerRes.data ?? []) {
          const cost = Math.max(0, Number(row.cost_usd ?? 0) || 0);
          const day = row.created_at.slice(0, 10);
          if (day === todayKey) ledgerDaily += cost;
          if (day.slice(0, 7) === monthPrefix) ledgerMonthly += cost;
        }
        for (const row of msgRes.data ?? []) {
          const usage =
            row.token_usage && typeof row.token_usage === 'object'
              ? (row.token_usage as { estimatedCostUsd?: number })
              : null;
          const cost = Math.max(
            0,
            Number(row.cost_usd ?? usage?.estimatedCostUsd ?? 0) || 0
          );
          const day = row.created_at.slice(0, 10);
          if (day === todayKey) msgDaily += cost;
          if (day.slice(0, 7) === monthPrefix) msgMonthly += cost;
        }
      }
    } catch {
      // Fail open on transient DB lookup failure so legitimate requests are not blocked by telemetry outage
      return {
        allowed: true,
        dailySpendUsd: 0,
        monthlySpendUsd: 0,
        dailyCapUsd,
        monthlyCapUsd,
      };
    }
  }

  const dailySpendUsd = Number(Math.max(ledgerDaily, msgDaily).toFixed(6));
  const monthlySpendUsd = Number(
    Math.max(ledgerMonthly, msgMonthly).toFixed(6)
  );

  if (dailyCapUsd != null && dailySpendUsd >= dailyCapUsd) {
    return {
      allowed: false,
      exceededPeriod: 'daily',
      dailySpendUsd,
      monthlySpendUsd,
      dailyCapUsd,
      monthlyCapUsd,
    };
  }

  if (monthlyCapUsd != null && monthlySpendUsd >= monthlyCapUsd) {
    return {
      allowed: false,
      exceededPeriod: 'monthly',
      dailySpendUsd,
      monthlySpendUsd,
      dailyCapUsd,
      monthlyCapUsd,
    };
  }

  return {
    allowed: true,
    dailySpendUsd,
    monthlySpendUsd,
    dailyCapUsd,
    monthlyCapUsd,
  };
}
