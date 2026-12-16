import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetMockDbForTests,
  setMockUserApiKeyForTests,
} from '@/lib/db/queries';
import {
  classifyPromptWithOrchestrator,
  enhancePromptWithOrchestrator,
  generateThreadTitleWithOrchestrator,
  resolveOrchestratorCandidates,
  resolveOrchestratorExecution,
} from '../orchestrator';

describe('Orchestration Layer Model', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    vi.resetModules();
    resetMockDbForTests();
    process.env = { ...originalEnv };
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.MISTRAL_API_KEY;
    delete process.env.COHERE_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('auto-falls back cleanly when chosen orchestrator provider has no API key', async () => {
    setMockUserApiKeyForTests('user-orch', 'openai', 'sk-live-openai-test-key-1234');

    const resolved = await resolveOrchestratorExecution({
      orchestratorModelId: 'gemini-3.5-flash-lite',
      fallbackModelId: 'gpt-6-luna',
      userId: 'user-orch',
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.modelDef.id).toBe('gpt-6-luna');
    expect(resolved?.usedFallback).toBe(true);
    expect(resolved?.reason).toContain('fell back');
  });

  it('uses chosen orchestrator model directly when its provider key exists', async () => {
    setMockUserApiKeyForTests(
      'user-orch',
      'anthropic',
      'sk-ant-live-test-key-1234'
    );

    const resolved = await resolveOrchestratorExecution({
      orchestratorModelId: 'claude-haiku-5-5',
      userId: 'user-orch',
    });

    expect(resolved).not.toBeNull();
    expect(resolved?.modelDef.id).toBe('claude-haiku-5-5');
    expect(resolved?.usedFallback).toBe(false);
  });

  it('classifies prompts quickly with deterministic fallback when offline/unkeyed', async () => {
    const result = await classifyPromptWithOrchestrator({
      promptText: 'Debug my React TypeScript custom hook race condition',
      orchestratorModelId: 'gemini-3.5-flash-lite',
      availableProviders: new Set(),
    });

    expect(result.intent).toBe('deep_coding');
    expect(result.orchestratedBy).toBe('gemini-3.5-flash-lite');
    expect(result.modelId).toBeTruthy();
    expect(result.source).toBe('heuristic');
  });

  it('fails honestly on enhance when unkeyed unless demoPreviewMode is enabled, and generates titles', async () => {
    const honestErr = await enhancePromptWithOrchestrator({
      promptText: 'Compare SQLite WAL mode vs Postgres advisory locks',
      orchestratorModelId: 'gpt-6-luna',
    });
    expect(honestErr.ok).toBe(false);
    expect(honestErr.errorCode).toBe('KEY_MISSING');
    expect(honestErr.text).toBe('Compare SQLite WAL mode vs Postgres advisory locks');

    const preview = await enhancePromptWithOrchestrator({
      promptText: 'Compare SQLite WAL mode vs Postgres advisory locks',
      orchestratorModelId: 'gpt-6-luna',
      demoPreviewMode: true,
    });
    expect(preview.ok).toBe(true);
    expect(preview.source).toBe('demo_preview');
    expect(preview.text).toContain('Objective:');
    expect(preview.text).toContain('Requirements:');
    expect(preview.text).toContain('Output Format:');

    const titled = await generateThreadTitleWithOrchestrator({
      userMessage: 'Implement distributed rate limiting with Redis Lua scripts',
      orchestratorModelId: 'claude-haiku-5-5',
    });
    expect(titled.text.length).toBeGreaterThan(5);
    expect(titled.text).toContain('Implement distributed rate limiting');
  });

  it('excludes allam-2-7b from orchestrator candidates for non-Arabic prompts but permits it for Arabic script', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_groq_key_12345';

    const englishCandidates = await resolveOrchestratorCandidates({
      orchestratorModelId: 'gemini-3.5-flash-lite',
      promptText: "Hi, I'm Ethan",
    });
    expect(englishCandidates.map((c) => c.modelDef.id)).not.toContain(
      'allam-2-7b'
    );

    const requestedAllamEnglish = await resolveOrchestratorCandidates({
      orchestratorModelId: 'allam-2-7b',
      promptText: 'Explain sliding window rate limiting in TypeScript',
    });
    expect(requestedAllamEnglish.map((c) => c.modelDef.id)).not.toContain(
      'allam-2-7b'
    );

    const arabicCandidates = await resolveOrchestratorCandidates({
      orchestratorModelId: 'gemini-3.5-flash-lite',
      promptText: 'مرحبا، اسمي إيثان',
    });
    expect(arabicCandidates.map((c) => c.modelDef.id)).toContain('allam-2-7b');
  });
});
