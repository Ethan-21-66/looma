import { Output, generateText } from 'ai';
import { z } from 'zod';
import type { HandoffLedger } from '@/types/ai';
import { DEFAULT_MODEL_ID, getModelById } from './registry';
import {
  type RouterMessage,
  buildLanguageModel,
  resolveProviderApiKey,
} from './router';

export const HandoffLedgerPayloadSchema = z.object({
  goal: z.string().min(1),
  decisions: z.array(z.string()),
  constraints: z.array(z.string()),
  currentState: z.string().min(1),
  openQuestions: z.array(z.string()),
});

export function formatHandoffSystemPrompt(
  ledger: HandoffLedger | null | undefined,
  baseSystemPrompt?: string
): string {
  const parts: string[] = [
    baseSystemPrompt?.trim() ||
      'You are Looma, a precise, helpful multi-model AI workspace assistant.',
  ];

  if (!ledger) {
    return parts.join('\n\n');
  }

  const lines = [
    '<context_handoff_ledger>',
    `Previous Model: ${ledger.lastModelId}`,
    `Updated At: ${ledger.updatedAt}`,
    `Primary Goal: ${ledger.goal}`,
    `Current State: ${ledger.currentState}`,
    ledger.decisions.length > 0
      ? `Decisions Made:\n${ledger.decisions.map((d) => `- ${d}`).join('\n')}`
      : 'Decisions Made: None recorded yet',
    ledger.constraints.length > 0
      ? `Constraints:\n${ledger.constraints.map((c) => `- ${c}`).join('\n')}`
      : 'Constraints: None recorded yet',
    ledger.openQuestions.length > 0
      ? `Open Questions:\n${ledger.openQuestions.map((q) => `- ${q}`).join('\n')}`
      : 'Open Questions: None',
    '</context_handoff_ledger>',
    'Continue seamlessly from this state ledger without asking the user to repeat prior context.',
  ];

  parts.push(lines.join('\n'));
  return parts.join('\n\n');
}

export function buildDeterministicHandoffLedger(params: {
  previousModelId: string;
  messages: RouterMessage[];
  previousLedger?: HandoffLedger | null;
}): HandoffLedger {
  const userMessages = params.messages.filter((m) => m.role === 'user');
  const assistantMessages = params.messages.filter(
    (m) => m.role === 'assistant'
  );

  const firstUser = userMessages[0]?.content.trim();
  const latestUser = userMessages[userMessages.length - 1]?.content.trim();
  const latestAssistant =
    assistantMessages[assistantMessages.length - 1]?.content.trim();

  const decisions = [...(params.previousLedger?.decisions ?? [])];
  if (latestAssistant) {
    const summarySnippet = latestAssistant.split('\n')[0]?.slice(0, 140);
    if (summarySnippet && !decisions.includes(summarySnippet)) {
      decisions.push(summarySnippet);
    }
  }

  const constraints = [...(params.previousLedger?.constraints ?? [])];
  for (const msg of userMessages) {
    if (
      /\b(must|never|strict|only|without|constraint)\b/i.test(msg.content) &&
      constraints.length < 5
    ) {
      const snippet = msg.content.trim().slice(0, 140);
      if (!constraints.includes(snippet)) {
        constraints.push(snippet);
      }
    }
  }

  const openQuestions: string[] = [];
  if (latestUser?.includes('?')) {
    openQuestions.push(latestUser.slice(0, 140));
  }

  return {
    goal:
      params.previousLedger?.goal ||
      firstUser?.slice(0, 160) ||
      'Continue ongoing workspace conversation',
    decisions: decisions.slice(-5),
    constraints: constraints.slice(-5),
    currentState:
      latestAssistant?.slice(0, 200) ||
      latestUser?.slice(0, 200) ||
      params.previousLedger?.currentState ||
      'Thread initialized.',
    openQuestions,
    lastModelId: params.previousModelId,
    updatedAt: new Date().toISOString(),
  };
}

export async function generateHandoffLedger(params: {
  previousModelId: string;
  nextModelId: string;
  messages: RouterMessage[];
  previousLedger?: HandoffLedger | null;
  userId?: string | null;
}): Promise<HandoffLedger> {
  const summarizerModel =
    getModelById(params.previousModelId) ??
    getModelById(DEFAULT_MODEL_ID)!;

  const resolvedKey = await resolveProviderApiKey(
    summarizerModel.provider,
    params.userId
  );

  if (!resolvedKey || params.messages.length === 0) {
    return buildDeterministicHandoffLedger({
      previousModelId: params.previousModelId,
      messages: params.messages,
      previousLedger: params.previousLedger,
    });
  }

  try {
    const transcript = params.messages
      .slice(-12)
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join('\n\n');

    const { output } = await generateText({
      model: buildLanguageModel(summarizerModel, resolvedKey.apiKey),
      output: Output.object({ schema: HandoffLedgerPayloadSchema }),
      system:
        'Compress this conversation into a concise, lossless state ledger so a different AI model can continue seamlessly.',
      prompt: [
        params.previousLedger
          ? `Prior Ledger: ${JSON.stringify(params.previousLedger)}`
          : '',
        `Switching from ${params.previousModelId} to ${params.nextModelId}.`,
        `Transcript:\n${transcript}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    });

    return {
      ...output,
      lastModelId: params.previousModelId,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    console.warn('LLM handoff compression failed, using deterministic fallback:', err);
    return buildDeterministicHandoffLedger({
      previousModelId: params.previousModelId,
      messages: params.messages,
      previousLedger: params.previousLedger,
    });
  }
}
