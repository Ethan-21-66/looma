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

  it('falls back cleanly to mock citations when TAVILY_API_KEY is unset or placeholder', async () => {
    process.env.TAVILY_API_KEY = 'tvly-...';
    const result = await searchWebWithTavily({
      query: 'Next.js 16 proxy.ts',
    });

    expect(result.source).toBe('mock');
    expect(result.citations.length).toBeGreaterThan(0);
    expect(result.citations[0].url).toContain('https://');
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
