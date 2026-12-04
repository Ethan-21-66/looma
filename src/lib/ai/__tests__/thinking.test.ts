import { describe, expect, it } from 'vitest';
import { parseThinkingFromContent } from '../thinking';

describe('parseThinkingFromContent', () => {
  it('extracts closed <think> blocks cleanly and leaves visible prose', () => {
    const res = parseThinkingFromContent(
      '<think>Check constraints and edge cases.\nCompare O(n) vs O(log n).</think>\n\nUse binary search.'
    );
    expect(res.thinking).toContain('Check constraints');
    expect(res.isThinkingOpen).toBe(false);
    expect(res.visibleContent).toBe('Use binary search.');
  });

  it('tracks open streaming <thinking> blocks safely before closing tag arrives', () => {
    const res = parseThinkingFromContent(
      '<thinking>Analyzing architecture tradeoffs'
    );
    expect(res.thinking).toBe('Analyzing architecture tradeoffs');
    expect(res.isThinkingOpen).toBe(true);
    expect(res.visibleContent).toBe('');
  });

  it('passes through regular responses unmodified', () => {
    const res = parseThinkingFromContent('Direct answer with inline $x^2$.');
    expect(res.thinking).toBeNull();
    expect(res.isThinkingOpen).toBe(false);
    expect(res.visibleContent).toBe('Direct answer with inline $x^2$.');
  });
});
