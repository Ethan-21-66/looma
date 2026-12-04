import { describe, expect, it } from 'vitest';
import type { HandoffLedger } from '@/types/ai';
import {
  buildDeterministicHandoffLedger,
  formatHandoffSystemPrompt,
  generateHandoffLedger,
} from '../handoff';

describe('Lossless Context Handoff', () => {
  it('builds a structured handoff ledger deterministically from conversation messages', () => {
    const ledger = buildDeterministicHandoffLedger({
      previousModelId: 'gemini-4-carbon',
      messages: [
        {
          role: 'user',
          content: 'Build an SSE router. Must strictly use TypeScript.',
        },
        {
          role: 'assistant',
          content: 'Created /api/chat SSE stream with AbortSignal forwarding.',
        },
        {
          role: 'user',
          content: 'How should we handle 429 rate limits?',
        },
      ],
    });

    expect(ledger.goal).toContain('Build an SSE router');
    expect(ledger.constraints[0]).toContain('strictly use TypeScript');
    expect(ledger.decisions[0]).toContain('/api/chat SSE stream');
    expect(ledger.openQuestions[0]).toContain('429 rate limits?');
    expect(ledger.lastModelId).toBe('gemini-4-carbon');
  });

  it('injects handoff ledger into system prompt cleanly', () => {
    const ledger: HandoffLedger = {
      goal: 'Design Looma multi-model workspace',
      decisions: ['Use Clerk JWT + Supabase RLS'],
      constraints: ['TypeScript strict: true'],
      currentState: 'Slice 1 complete',
      openQuestions: ['Which fallback order for Claude?'],
      lastModelId: 'gemini-4-carbon',
      updatedAt: '2026-11-30T12:00:00.000Z',
    };

    const prompt = formatHandoffSystemPrompt(ledger);
    expect(prompt).toContain('<context_handoff_ledger>');
    expect(prompt).toContain('Previous Model: gemini-4-carbon');
    expect(prompt).toContain('Use Clerk JWT + Supabase RLS');
    expect(prompt).toContain('TypeScript strict: true');
    expect(prompt).toContain('Which fallback order for Claude?');
    expect(prompt).toContain('</context_handoff_ledger>');
  });

  it('generates handoff ledger safely offline when no API keys exist', async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    const ledger = await generateHandoffLedger({
      previousModelId: 'gemini-4-carbon',
      nextModelId: 'claude-sonnet-5-5',
      messages: [
        { role: 'user', content: 'Architect the billing webhook.' },
        { role: 'assistant', content: 'Verified Svix signature headers.' },
      ],
    });

    expect(ledger.goal).toContain('Architect the billing webhook');
    expect(ledger.lastModelId).toBe('gemini-4-carbon');
  });
});
