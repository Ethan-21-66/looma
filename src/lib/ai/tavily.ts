import { tavily } from '@tavily/core';
import { getDecryptedUserApiKey } from '@/lib/db/queries';
import type { CitationRef } from '@/types/ai';
import { isUsableKey } from './router';

export interface TavilySearchOutput {
  ok: boolean;
  query: string;
  citations: CitationRef[];
  source: 'live' | 'demo_preview' | 'error';
  answer?: string;
  errorCode?: 'KEY_MISSING' | 'TIMEOUT' | 'UPSTREAM_5XX' | 'VALIDATION';
  errorMessage?: string;
}

export async function resolveTavilyApiKey(
  userId?: string | null
): Promise<string | null> {
  if (userId) {
    const byok = await getDecryptedUserApiKey(userId, 'tavily');
    if (isUsableKey(byok)) return byok;
  }

  const envKey = process.env.TAVILY_API_KEY;
  if (isUsableKey(envKey)) return envKey;

  return null;
}

export function formatCitationsSystemContext(citations: CitationRef[]): string {
  if (citations.length === 0) return '';

  const lines = [
    '<web_search_results>',
    ...citations.map(
      (c, i) => `[${i + 1}] ${c.title} (${c.url})\n${c.snippet}`
    ),
    '</web_search_results>',
    'Use these web search results for up-to-date grounding and cite relevant sources using [1], [2], etc.',
  ];
  return lines.join('\n\n');
}

export function buildMockCitations(query: string): CitationRef[] {
  const encoded = encodeURIComponent(query.trim());
  return [
    {
      title: `Tavily Web Context: ${query.slice(0, 60)}`,
      url: `https://tavily.com/?q=${encoded}`,
      snippet: `Local dev citation fallback for "${query}". Add TAVILY_API_KEY in .env.local or Settings for live web grounding.`,
    },
    {
      title: 'Looma Multi-Model Grounding Reference',
      url: 'https://docs.tavily.com/documentation/api-reference/endpoint/search',
      snippet:
        'Tavily Search API returns ranked snippets, titles, and URLs optimized for LLM context injection.',
    },
  ];
}

export async function searchWebWithTavily(params: {
  query: string;
  userId?: string | null;
  maxResults?: number;
  demoPreviewMode?: boolean;
}): Promise<TavilySearchOutput> {
  const trimmed = params.query.trim();
  if (!trimmed) {
    return {
      ok: false,
      query: '',
      citations: [],
      source: 'error',
      errorCode: 'VALIDATION',
      errorMessage: 'Search query cannot be empty.',
    };
  }

  const apiKey = await resolveTavilyApiKey(params.userId);
  if (!apiKey) {
    if (params.demoPreviewMode) {
      return {
        ok: true,
        query: trimmed,
        citations: buildMockCitations(trimmed),
        source: 'demo_preview',
      };
    }
    return {
      ok: false,
      query: trimmed,
      citations: [],
      source: 'error',
      errorCode: 'KEY_MISSING',
      errorMessage:
        'No Tavily API key configured. Add TAVILY_API_KEY or your BYOK Tavily key in Settings.',
    };
  }

  try {
    const client = tavily({ apiKey });
    const response = await client.search(trimmed, {
      maxResults: params.maxResults ?? 5,
      searchDepth: 'basic',
      includeAnswer: false,
    });

    const citations: CitationRef[] = (response.results ?? []).map((item) => ({
      title: item.title || item.url,
      url: item.url,
      snippet: item.content.slice(0, 320),
    }));

    return {
      ok: true,
      query: trimmed,
      citations,
      source: 'live',
      answer: response.answer,
    };
  } catch (err) {
    if (params.demoPreviewMode) {
      return {
        ok: true,
        query: trimmed,
        citations: buildMockCitations(trimmed),
        source: 'demo_preview',
      };
    }
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' ||
        err.name === 'AbortError' ||
        /timeout|timed out/i.test(err.message));
    return {
      ok: false,
      query: trimmed,
      citations: [],
      source: 'error',
      errorCode: isTimeout ? 'TIMEOUT' : 'UPSTREAM_5XX',
      errorMessage: isTimeout
        ? 'Tavily web search timed out. Try again shortly.'
        : 'Tavily web search upstream call failed.',
    };
  }
}
