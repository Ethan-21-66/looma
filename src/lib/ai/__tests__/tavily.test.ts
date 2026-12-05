import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildMockCitations,
  formatCitationsSystemContext,
  searchWebWithTavily,
} from '../tavily';

describe('Tavily Web Grounding', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.TAVILY_API_KEY;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns honest KEY_MISSING error when TAVILY_API_KEY is unset or placeholder unless demoPreviewMode is enabled', async () => {
    process.env.TAVILY_API_KEY = 'tvly-...';
    const liveAttempt = await searchWebWithTavily({
      query: 'Next.js 16 proxy.ts',
    });

    expect(liveAttempt.ok).toBe(false);
    expect(liveAttempt.source).toBe('error');
    expect(liveAttempt.errorCode).toBe('KEY_MISSING');
    expect(liveAttempt.citations).toEqual([]);

    const demoAttempt = await searchWebWithTavily({
      query: 'Next.js 16 proxy.ts',
      demoPreviewMode: true,
    });
    expect(demoAttempt.ok).toBe(true);
    expect(demoAttempt.source).toBe('demo_preview');
    expect(demoAttempt.citations.length).toBeGreaterThan(0);
    expect(demoAttempt.citations[0].url).toContain('https://');
  });

  it('formats citations into <web_search_results> system context', () => {
    const citations = buildMockCitations('Supabase pgvector');
    const context = formatCitationsSystemContext(citations);

    expect(context).toContain('<web_search_results>');
    expect(context).toContain('[1]');
    expect(context).toContain('https://');
    expect(context).toContain('</web_search_results>');
  });
});
