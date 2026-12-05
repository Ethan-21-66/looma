import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import { UnifiedComposer } from '../UnifiedComposer';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

describe('UnifiedComposer', () => {
  beforeEach(() => {
    useWorkspaceStore.setState({
      activeModel: 'gemini-4-hydrogen',
      compareModels: ['gemini-4-hydrogen', 'claude-sonnet-5-5'],
      mode: 'chat',
      isLeftRailCollapsed: false,
      isCanvasOpen: false,
      tavilyEnabled: false,
      activeWorkspaceId: 'ws-general',
      activeThreadId: null,
      drafts: {},
      sessionTokens: 0,
      sessionCostUsd: 0,
      streamingThreadId: null,
      activeAbortController: null,
    });
  });

  it('renders skeleton state when isLoading is true', () => {
    render(<UnifiedComposer isLoading />);
    expect(screen.getByTestId('unified-composer-skeleton')).toBeInTheDocument();
  });

  it('shows slash command menu when typing "/" and submits message', () => {
    const onSend = vi.fn();
    render(<UnifiedComposer threadKey="t-1" onSendMessage={onSend} />);

    const textarea = screen.getByLabelText(/prompt composer/i);
    fireEvent.change(textarea, { target: { value: '/' } });
    expect(screen.getByText('Slash Commands')).toBeInTheDocument();
    expect(screen.getByText('/compare')).toBeInTheDocument();
    expect(screen.getByText('/search')).toBeInTheDocument();

    fireEvent.click(screen.getByText('/search'));
    expect(useWorkspaceStore.getState().tavilyEnabled).toBe(true);

    fireEvent.change(textarea, { target: { value: 'Hello Looma' } });
    fireEvent.click(screen.getByRole('button', { name: /send message/i }));

    expect(onSend).toHaveBeenCalledWith({
      content: 'Hello Looma',
      files: [],
      tavilyEnabled: true,
      modelId: 'gemini-4-hydrogen',
    });
    expect(useWorkspaceStore.getState().drafts['t-1']).toBeUndefined();
  });

  it('renders interactive model selector pill inside composer', () => {
    render(<UnifiedComposer threadKey="t-1" />);
    const selectorBtn = screen.getByRole('button', {
      name: /select model in composer/i,
    });
    expect(selectorBtn).toHaveTextContent('Gemini 4 Hydrogen');
    fireEvent.click(selectorBtn);
    expect(screen.getByText('Active Chat Model')).toBeInTheDocument();
  });

  it('shows Stop streaming button while active thread is streaming', () => {
    const stopStreaming = vi.fn();
    useWorkspaceStore.setState({
      streamingThreadId: 't-1',
      stopStreaming,
    });

    render(<UnifiedComposer threadKey="t-1" />);
    const stopBtn = screen.getByRole('button', { name: /stop streaming/i });
    expect(stopBtn).toBeInTheDocument();
    fireEvent.click(stopBtn);
    expect(stopStreaming).toHaveBeenCalledTimes(1);
  });

  it('shows unmistakable disabled Send state, fuzzy slash commands, @mentions, capability warning, and enhancement diff', async () => {
    const onSend = vi.fn();
    render(<UnifiedComposer threadKey="t-1" onSendMessage={onSend} />);

    // Disabled Send button state when composer empty
    const sendBtn = screen.getByRole('button', { name: /send message/i });
    expect(sendBtn).toBeDisabled();
    expect(sendBtn.className).toContain('disabled:opacity-45');
    expect(sendBtn.className).toContain('disabled:bg-[var(--bg-subtle)]');
    expect(sendBtn.className).toContain('disabled:pointer-events-none');

    // Keyboard hint visible
    expect(
      screen.getByText(/Enter to send · Shift\+Enter for newline/i)
    ).toBeInTheDocument();

    // Fuzzy slash command filter for /translate and /explain
    const textarea = screen.getByLabelText(/prompt composer/i);
    fireEvent.change(textarea, { target: { value: '/tran' } });
    expect(screen.getByText('/translate')).toBeInTheDocument();

    // @-mention autocomplete + live token count estimate
    fireEvent.change(textarea, { target: { value: '@flash Explain Looma' } });
    expect(screen.getByText(/draft tok/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Routing this turn to Gemini 3\.5 Flash/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /send message/i }));
    expect(onSend).toHaveBeenCalledWith(
      expect.objectContaining({
        modelId: 'gemini-3.5-flash',
      })
    );

    // Non-vision custom model capability warning on image upload
    useWorkspaceStore.setState({
      customModels: [
        {
          id: 'custom:local-text-only',
          providerId: 'prov-1',
          providerName: 'Local',
          baseUrl: 'http://localhost:11434/v1',
          modelSlug: 'deepseek-r1',
          displayName: 'DeepSeek Local',
          contextWindow: 128_000,
          supportsVision: false,
          isEnabled: true,
          hasApiKey: true,
        },
      ],
      activeModel: 'custom:local-text-only',
    });
    const fileInput = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const pngFile = new File(['img'], 'arch.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    expect(
      screen.getByText(/does not support image inputs/i)
    ).toBeInTheDocument();

    // Magic prompt enhancer shows Before / After diff with Accept & Reject
    const fetchSpy = vi
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ enhancedPrompt: 'Enhanced objective draft' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    fireEvent.change(textarea, { target: { value: 'Summarize Q4 metrics' } });
    fireEvent.click(screen.getByRole('button', { name: /enhance prompt/i }));

    expect(
      await screen.findByText(/Orchestrator Prompt Diff Preview/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Enhanced objective draft')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /accept/i }));
    expect(textarea).toHaveValue('Enhanced objective draft');

    fetchSpy.mockRestore();
  });

  it('supports clipboard paste image thumbnails, PDF capability warnings, and localStorage draft autosave', () => {
    useWorkspaceStore.setState({
      customModels: [
        {
          id: 'custom:local-text-only',
          providerId: 'prov-1',
          providerName: 'Local',
          baseUrl: 'http://localhost:11434/v1',
          modelSlug: 'deepseek-r1',
          displayName: 'DeepSeek Local',
          contextWindow: 128_000,
          supportsVision: false,
          isEnabled: true,
          hasApiKey: true,
        },
      ],
      activeModel: 'custom:local-text-only',
    });
    render(<UnifiedComposer threadKey="t-paste" />);

    const textarea = screen.getByLabelText(/prompt composer/i);
    const pastedPng = new File(['pngdata'], 'pasted-shot.png', {
      type: 'image/png',
    });
    fireEvent.paste(textarea, {
      clipboardData: {
        files: [pastedPng],
        items: [],
      },
    });
    expect(screen.getByAltText('pasted-shot.png')).toBeInTheDocument();

    const fileInput = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.7'], 'contract.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    expect(
      screen.getByText(/does not support.*PDF/i)
    ).toBeInTheDocument();

    fireEvent.change(textarea, { target: { value: 'Autosaved draft text' } });
    expect(localStorage.getItem('looma-draft:t-paste')).toBe(
      'Autosaved draft text'
    );
  });
});
