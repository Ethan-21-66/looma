import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildWorkspaceLaunchUrl,
  clearPendingLaunchIntent,
  MAX_SHOWCASE_PROMPT_LENGTH,
  parseWorkspaceLaunchIntent,
  readPendingLaunchIntent,
  sanitizeShowcasePrompt,
  savePendingLaunchIntent,
} from '../launch-intent';

describe('Showcase Launch-Intent Contract', () => {
  beforeEach(() => {
    clearPendingLaunchIntent();
  });

  it('sanitizes control characters, preserves newlines, and caps prompt length at 2,000 chars', () => {
    const dirty = '  Hello\u0000\u0007 world\r\nLine 2\u001B[31m  ';
    expect(sanitizeShowcasePrompt(dirty)).toBe('Hello world\nLine 2[31m');

    const oversized = 'A'.repeat(MAX_SHOWCASE_PROMPT_LENGTH + 450);
    const capped = sanitizeShowcasePrompt(oversized);
    expect(capped.length).toBe(MAX_SHOWCASE_PROMPT_LENGTH);
  });

  it('builds and parses validated URLs with prefill-only invariant (autoSend: false)', () => {
    const url = buildWorkspaceLaunchUrl({
      mode: 'compare',
      prompt: 'Compare latency & cost across models <script>alert(1)</script>',
      from: 'showcase',
    });

    expect(url).toMatch(/^\/workspace\?/);
    expect(url).toContain('mode=compare');
    expect(url).toContain('from=showcase');

    const queryString = url.slice(url.indexOf('?'));
    const parsed = parseWorkspaceLaunchIntent(queryString);
    expect(parsed).not.toBeNull();
    expect(parsed?.mode).toBe('compare');
    expect(parsed?.fromShowcase).toBe(true);
    expect(parsed?.autoSend).toBe(false);
    expect(parsed?.prompt).toBe(
      'Compare latency & cost across models <script>alert(1)</script>'
    );
  });

  it('falls back to chat for invalid mode and opens Canvas when mode=canvas', () => {
    const invalid = parseWorkspaceLaunchIntent(
      '?mode=exec_shell&prompt=hello&from=showcase'
    );
    expect(invalid?.mode).toBe('chat');
    expect(invalid?.openCanvas).toBe(false);

    const canvas = parseWorkspaceLaunchIntent(
      '?mode=canvas&prompt=build+card&from=showcase'
    );
    expect(canvas?.mode).toBe('canvas');
    expect(canvas?.openCanvas).toBe(true);
    expect(canvas?.autoSend).toBe(false);
  });

  it('persists and restores pending launch intent across sign-in redirects via sessionStorage', () => {
    const intent = parseWorkspaceLaunchIntent(
      '?mode=studio&prompt=storyboard+prompt&from=showcase'
    );
    expect(intent).not.toBeNull();
    savePendingLaunchIntent(intent!);

    const restored = readPendingLaunchIntent();
    expect(restored).not.toBeNull();
    expect(restored?.mode).toBe('studio');
    expect(restored?.prompt).toBe('storyboard prompt');
    expect(restored?.fromShowcase).toBe(true);
    expect(restored?.autoSend).toBe(false);

    clearPendingLaunchIntent();
    expect(readPendingLaunchIntent()).toBeNull();
  });
});
