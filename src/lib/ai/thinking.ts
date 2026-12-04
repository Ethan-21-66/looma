export interface ParsedThinkingResult {
  thinking: string | null;
  isThinkingOpen: boolean;
  visibleContent: string;
}

/**
 * Extracts `<think>...</think>` or `<thinking>...</thinking>` blocks cleanly
 * from streamed or completed model output so reasoning stays collapsible by default.
 */
export function parseThinkingFromContent(raw: string): ParsedThinkingResult {
  if (!raw) {
    return { thinking: null, isThinkingOpen: false, visibleContent: '' };
  }

  const closedPattern = /<(think|thinking)>([\s\S]*?)<\/\1>/gi;
  const thoughts: string[] = [];
  let visible = raw.replace(closedPattern, (_, _tag: string, inner: string) => {
    const trimmedInner = inner.trim();
    if (trimmedInner) thoughts.push(trimmedInner);
    return '';
  });

  // Handle still-streaming unclosed <think> or <thinking> block
  let isThinkingOpen = false;
  const openMatch = /<(think|thinking)>([\s\S]*)$/i.exec(visible);
  if (openMatch) {
    isThinkingOpen = true;
    const partial = openMatch[2].trim();
    if (partial) thoughts.push(partial);
    visible = visible.slice(0, openMatch.index);
  }

  return {
    thinking: thoughts.length > 0 ? thoughts.join('\n\n') : null,
    isThinkingOpen,
    visibleContent: visible.trimStart(),
  };
}
