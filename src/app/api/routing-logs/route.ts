import { NextResponse } from 'next/server';
import { estimateCostUsd } from '@/lib/ai/registry';
import { requireApiContext } from '@/lib/api/auth-guard';
import { withRequestIdHeader } from '@/lib/api/errors';
import { listRoutingLogs } from '@/lib/db/queries';
import type { RoutingLogEntry, RoutingPolicy } from '@/types/ai';

export async function GET(req?: Request) {
  const ctx = await requireApiContext(req);
  if (!ctx.ok) {
    return ctx.response;
  }
  const rows = await listRoutingLogs(ctx.userId, 60);

  const logs: RoutingLogEntry[] = rows.map((row) => {
    const actual = Number(row.estimated_cost_usd ?? 0);
    const baseline =
      Number(row.baseline_cost_usd ?? 0) ||
      estimateCostUsd('gemini-4-hydrogen', row.input_tokens, row.output_tokens);
    const policy =
      row.policy === 'fastest' ||
      row.policy === 'cheapest' ||
      row.policy === 'privacy_first'
        ? (row.policy as RoutingPolicy)
        : 'best_quality';

    const orchestratorSource =
      row.orchestrator_source === 'llm' || row.orchestrator_source === 'heuristic'
        ? row.orchestrator_source
        : undefined;

    return {
      id: row.id,
      threadId: row.thread_id,
      promptPreview: row.reason ?? 'Routed turn',
      selectedModelId: row.selected_model,
      policy,
      reason: row.reason ?? 'Smart auto-route selection',
      orchestratorSource,
      estimatedCostUsd: actual,
      baselineCostUsd: baseline,
      estimatedSavingsUsd: Math.max(0, Number((baseline - actual).toFixed(6))),
      createdAt: row.created_at,
    };
  });

  return withRequestIdHeader(NextResponse.json({ logs }), ctx.requestId);
}
