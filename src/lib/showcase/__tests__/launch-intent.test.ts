import { beforeEach, describe, expect, it } from 'vitest';
import {
  ALLOWED_LAUNCH_MODES,
  buildWorkspaceLaunchUrl,
  clearPendingLaunchIntent,
  MAX_SHOWCASE_PROMPT_LENGTH,
  parseWorkspaceLaunchIntent,
  readPendingLaunchIntent,
  sanitizeClerkRedirectUrl,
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

  it('builds and parses validated URLs for all 3 modes with prefill-only invariant (autoSend: false)', () => {
    for (const mode of ALLOWED_LAUNCH_MODES) {
      const prompt = `Prompt for ${mode} mode with special chars & ? =`;
      const url = buildWorkspaceLaunchUrl({
        mode,
        prompt,
        from: 'showcase',
      });

      expect(url).toMatch(/^\/workspace\?/);
      expect(url).toContain(`mode=${mode}`);
      expect(url).toContain('from=showcase');

      const queryString = url.slice(url.indexOf('?'));
      const parsed = parseWorkspaceLaunchIntent(queryString);
      expect(parsed).not.toBeNull();
      expect(parsed?.mode).toBe(mode);
      expect(parsed?.prompt).toBe(prompt);
      expect(parsed?.openCanvas).toBe(mode === 'canvas');
      expect(parsed?.fromShowcase).toBe(true);
      expect(parsed?.autoSend).toBe(false);
    }
  });

  it('caps oversized prompts inside buildWorkspaceLaunchUrl and parseWorkspaceLaunchIntent', () => {
    const oversized = 'Kyoto '.repeat(500);
    const url = buildWorkspaceLaunchUrl({
      mode: 'chat',
      prompt: oversized,
      from: 'showcase',
    });
    const parsed = parseWorkspaceLaunchIntent(url.slice(url.indexOf('?')));
    expect(parsed?.prompt.length).toBeLessThanOrEqual(MAX_SHOWCASE_PROMPT_LENGTH);
    expect(parsed?.autoSend).toBe(false);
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

  it('preserves validated launch intent through Clerk redirect_url while blocking open redirects', () => {
    const launch = buildWorkspaceLaunchUrl({
      mode: 'compare',
      prompt: 'Compare visual analogy vs minimal code for recursion',
      from: 'showcase',
    });
    expect(sanitizeClerkRedirectUrl(launch)).toBe(launch);

    // Invalid mode inside redirect_url is normalized safely to chat
    expect(
      sanitizeClerkRedirectUrl('/workspace?mode=evil&prompt=hi&from=showcase')
    ).toBe('/workspace?mode=chat&prompt=hi&from=showcase');

    // External and protocol-relative open redirects are rejected
    expect(sanitizeClerkRedirectUrl('https://evil.example/phish')).toBe(
      '/workspace'
    );
    expect(sanitizeClerkRedirectUrl('//evil.example/workspace')).toBe(
      '/workspace'
    );
    expect(sanitizeClerkRedirectUrl('/\\evil.example')).toBe('/workspace');
  });

  it('persists and restores pending launch intent across sign-in redirects via sessionStorage', () => {
    const intent = parseWorkspaceLaunchIntent(
      '?mode=canvas&prompt=build+status+card&from=showcase'
    );
    expect(intent).not.toBeNull();
    savePendingLaunchIntent(intent!);

    const restored = readPendingLaunchIntent();
    expect(restored).not.toBeNull();
    expect(restored?.mode).toBe('canvas');
    expect(restored?.prompt).toBe('build status card');
    expect(restored?.fromShowcase).toBe(true);
    expect(restored?.autoSend).toBe(false);

    clearPendingLaunchIntent();
    expect(readPendingLaunchIntent()).toBeNull();
  });
});
