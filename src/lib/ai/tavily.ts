import { tavily } from '@tavily/core';
import { getDecryptedUserApiKey } from '@/lib/db/queries';
import type { CitationRef } from '@/types/ai';
import { isUsableKey } from './router';

export interface TavilySearchOutput {
  query: string;
  citations: CitationRef[];
  source: 'live' | 'mock';
  answer?: string;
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
}): Promise<TavilySearchOutput> {
  const trimmed = params.query.trim();
  if (!trimmed) {
    return { query: '', citations: [], source: 'mock' };
  }

  const apiKey = await resolveTavilyApiKey(params.userId);
  if (!apiKey) {
    return {
      query: trimmed,
      citations: buildMockCitations(trimmed),
      source: 'mock',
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
      query: trimmed,
      citations,
      source: 'live',
      answer: response.answer,
    };
  } catch (err) {
    console.warn('Tavily search failed, returning fallback notice:', err);
    return {
      query: trimmed,
      citations: buildMockCitations(trimmed),
      source: 'mock',
    };
  }
}
