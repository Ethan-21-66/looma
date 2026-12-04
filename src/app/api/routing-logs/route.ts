import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';
import { estimateCostUsd } from '@/lib/ai/registry';
import { isSupabaseMockMode } from '@/lib/db/env';
import { listRoutingLogs } from '@/lib/db/queries';
import type { RoutingLogEntry, RoutingPolicy } from '@/types/ai';

export async function GET() {
  const { userId } = await auth();
  if (!userId && !isSupabaseMockMode()) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const effectiveUserId = userId ?? 'local-dev-user';
  const rows = await listRoutingLogs(effectiveUserId, 60);

  const logs: RoutingLogEntry[] = rows.map((row) => {
    const actual = Number(row.estimated_cost_usd ?? 0);
    const baseline =
      Number(row.baseline_cost_usd ?? 0) ||
      estimateCostUsd('claude-opus-5-5', row.input_tokens, row.output_tokens);
    const policy =
      row.policy === 'fastest' ||
      row.policy === 'cheapest' ||
      row.policy === 'privacy_first'
        ? (row.policy as RoutingPolicy)
        : 'best_quality';

    return {
      id: row.id,
      threadId: row.thread_id,
      promptPreview: row.reason ?? 'Routed turn',
      selectedModelId: row.selected_model,
      policy,
      reason: row.reason ?? 'Smart auto-route selection',
      estimatedCostUsd: actual,
      baselineCostUsd: baseline,
      estimatedSavingsUsd: Math.max(0, Number((baseline - actual).toFixed(6))),
      createdAt: row.created_at,
    };
  });

  return NextResponse.json({ logs });
}
