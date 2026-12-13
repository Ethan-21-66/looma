import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const katexMockState = vi.hoisted(() => ({
  loadCount: 0,
  resolveGate: null as null | (() => void),
  pendingPromise: null as null | Promise<void>,
}));

vi.mock('katex', async () => {
  katexMockState.loadCount += 1;
  if (katexMockState.pendingPromise) {
    await katexMockState.pendingPromise;
  }
  const actual = await vi.importActual<typeof import('katex')>('katex');
  return actual;
});

describe('MarkdownRenderer lazy KaTeX loading', () => {
  beforeEach(() => {
    vi.resetModules();
    katexMockState.loadCount = 0;
    katexMockState.resolveGate = null;
    katexMockState.pendingPromise = null;
  });

  it('renders plain markdown without loading KaTeX', async () => {
    const { MarkdownRenderer } = await import('../MarkdownRenderer');

    render(
      <MarkdownRenderer
        content={
          '# Heading\n\nPlain text with **bold**, a price of $50, and [Looma](https://example.com).\n\n```bash\necho $PATH\n```'
        }
      />
    );

    expect(screen.getByText('Heading')).toBeInTheDocument();
    expect(screen.getByText('bold')).toBeInTheDocument();
    expect(screen.getByText(/price of \$50/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Looma' })).toHaveAttribute(
      'href',
      'https://example.com'
    );

    // Allow any microtasks/effects to settle and confirm katex was never imported
    await Promise.resolve();
    expect(katexMockState.loadCount).toBe(0);
  });

  it('shows code fallback while KaTeX loads and renders sanitized LaTeX math once resolved', async () => {
    katexMockState.pendingPromise = new Promise<void>((resolve) => {
      katexMockState.resolveGate = resolve;
    });

    const { MarkdownRenderer } = await import('../MarkdownRenderer');

    const { container } = render(
      <MarkdownRenderer
        content={'Energy formula $E = mc^2$ and ratio:\n\n$$\\frac{a}{b}$$'}
      />
    );

    // Initially displays clean <code> fallbacks while KaTeX chunk is pending
    const initialCodes = container.querySelectorAll('code');
    expect(
      Array.from(initialCodes).some((el) => el.textContent === 'E = mc^2')
    ).toBe(true);
    expect(
      Array.from(initialCodes).some((el) => el.textContent === '\\frac{a}{b}')
    ).toBe(true);
    expect(container.querySelector('.katex')).toBeNull();

    // Resolve the lazy import('katex') promise
    katexMockState.resolveGate?.();

    await waitFor(() => {
      const katexNodes = container.querySelectorAll('.katex');
      expect(katexNodes.length).toBeGreaterThanOrEqual(2);
    });

    expect(katexMockState.loadCount).toBe(1);
    expect(container.querySelector('script')).toBeNull();

    // Subsequent math message renders synchronously from cached module without re-importing
    const second = render(<MarkdownRenderer content={'Another $a^2 + b^2$'} />);
    expect(second.container.querySelector('.katex')).not.toBeNull();
    expect(katexMockState.loadCount).toBe(1);
  });
});
