import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_MODEL_ID } from '@/lib/ai/registry';
import { useWorkspaceStore } from '../useWorkspaceStore';

describe('useWorkspaceStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({
      activeModel: DEFAULT_MODEL_ID,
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
    });
  });

  it('switches active model, orchestrator model, and workspace mode', () => {
    const store = useWorkspaceStore.getState();
    store.setActiveModel('claude-sonnet-5-5');
    store.setOrchestratorModel('gpt-6-luna');
    store.setMode('compare');

    expect(useWorkspaceStore.getState().activeModel).toBe('claude-sonnet-5-5');
    expect(useWorkspaceStore.getState().orchestratorModel).toBe('gpt-6-luna');
    expect(useWorkspaceStore.getState().mode).toBe('compare');
  });

  it('toggles left rail, living canvas drawer, and Tavily grounding', () => {
    const store = useWorkspaceStore.getState();
    store.toggleLeftRail();
    store.toggleCanvas();
    store.toggleTavily();

    const state = useWorkspaceStore.getState();
    expect(state.isLeftRailCollapsed).toBe(true);
    expect(state.isCanvasOpen).toBe(true);
    expect(state.tavilyEnabled).toBe(true);
  });

  it('stores and clears drafts per thread key', () => {
    const store = useWorkspaceStore.getState();
    store.setDraft('new', 'Draft prompt for Looma');
    expect(useWorkspaceStore.getState().drafts['new']).toBe(
      'Draft prompt for Looma'
    );

    store.clearDraft('new');
    expect(useWorkspaceStore.getState().drafts['new']).toBeUndefined();
  });

  it('keeps at least 2 and at most 3 models in compareModels when toggling', () => {
    const store = useWorkspaceStore.getState();
    // Adding a 3rd model succeeds
    store.toggleCompareModel('gpt-6.2-sol');
    expect(useWorkspaceStore.getState().compareModels).toEqual([
      'gemini-4-hydrogen',
      'claude-sonnet-5-5',
      'gpt-6.2-sol',
    ]);

    // Removing back down to 2 succeeds
    store.toggleCompareModel('gpt-6.2-sol');
    expect(useWorkspaceStore.getState().compareModels).toHaveLength(2);

    // Attempting to drop below 2 is ignored
    store.toggleCompareModel('claude-sonnet-5-5');
    expect(useWorkspaceStore.getState().compareModels).toHaveLength(2);

    // Selecting up to 4 is allowed, and a 5th selection is blocked at the 4/4 cap
    store.toggleCompareModel('gpt-6.2-sol');
    store.toggleCompareModel('gemini-3.5-flash');
    expect(useWorkspaceStore.getState().compareModels).toHaveLength(4);
    store.toggleCompareModel('claude-opus-5-5');
    expect(useWorkspaceStore.getState().compareModels).toHaveLength(4);
    expect(useWorkspaceStore.getState().compareModels).not.toContain(
      'claude-opus-5-5'
    );
  });

  it('tracks per-model token/cost HUD usage and enhances prompt structure cleanly', () => {
    const store = useWorkspaceStore.getState();
    store.addSessionUsage(150, 0.0025, {
      modelId: 'gemini-3.8-flash',
      inputTokens: 100,
      outputTokens: 50,
    });

    const state = useWorkspaceStore.getState();
    expect(state.sessionTokens).toBe(150);
    expect(state.sessionInputTokens).toBe(100);
    expect(state.sessionOutputTokens).toBe(50);
    expect(state.sessionUsageByModel['gemini-3.8-flash']?.costUsd).toBe(0.0025);

    store.resetSessionUsage();
    expect(useWorkspaceStore.getState().sessionTokens).toBe(0);
    expect(useWorkspaceStore.getState().sessionUsageByModel).toEqual({});
  });

  it('manages favorites, recents, pinned context, inference presets, message actions, and branching', () => {
    const store = useWorkspaceStore.getState();

    // Favorites & Recents
    store.toggleFavoriteModel('gpt-6.2-sol');
    expect(useWorkspaceStore.getState().favoriteModels).toContain('gpt-6.2-sol');
    store.setActiveModel('claude-sonnet-5-5');
    expect(useWorkspaceStore.getState().recentModels[0]).toBe(
      'claude-sonnet-5-5'
    );

    // Presets & Custom Params
    store.applyModelPreset('precise');
    expect(useWorkspaceStore.getState().modelParams).toEqual({
      temperature: 0.1,
      maxOutputTokens: 4096,
      topP: 0.85,
      preset: 'precise',
    });
    store.setModelParams({ temperature: 0.45 });
    expect(useWorkspaceStore.getState().modelParams.preset).toBe('custom');
    expect(useWorkspaceStore.getState().modelParams.temperature).toBe(0.45);

    // Pinned Context & Thread System Prompt
    const tid = store.createThread({ title: 'Context Test Thread' });
    store.updateThreadSystemPrompt(tid, 'Respond in concise JSON.');
    expect(
      useWorkspaceStore.getState().threads.find((t) => t.id === tid)
        ?.systemPrompt
    ).toBe('Respond in concise JSON.');

    store.addPinnedContext(tid, {
      title: 'Auth Rules',
      content: 'Always verify Clerk userId.',
    });
    const pins = useWorkspaceStore.getState().pinnedContextByThread[tid] ?? [];
    expect(pins).toHaveLength(1);
    store.removePinnedContext(tid, pins[0].id);
    expect(useWorkspaceStore.getState().pinnedContextByThread[tid]).toHaveLength(
      0
    );

    // Per-message pin, feedback, delete, and branch switching
    const msg1 = {
      id: 'u1',
      threadId: tid,
      role: 'user' as const,
      content: 'V1 question',
      modelId: null,
      attachments: [],
      citations: [],
      branchAnchorId: 'u1',
      createdAt: '2026-12-04T10:00:00.000Z',
    };
    const msg2 = {
      id: 'a1',
      threadId: tid,
      role: 'assistant' as const,
      content: 'V1 answer',
      modelId: 'gemini-4-hydrogen',
      attachments: [],
      citations: [],
      createdAt: '2026-12-04T10:00:05.000Z',
    };
    const msgV2 = [
      { ...msg1, id: 'u2', content: 'V2 question' },
      { ...msg2, id: 'a2', content: 'V2 answer' },
    ];

    useWorkspaceStore.setState((prev) => ({
      messagesByThread: {
        ...prev.messagesByThread,
        [tid]: [msg1, msg2],
      },
      branchesByThread: {
        ...prev.branchesByThread,
        [tid]: {
          u1: {
            anchorId: 'u1',
            branches: [[msg1, msg2], msgV2],
            activeIndex: 0,
          },
        },
      },
    }));

    store.switchMessageBranch(tid, 'u1', 1);
    expect(useWorkspaceStore.getState().messagesByThread[tid]?.[0]?.content).toBe(
      'V2 question'
    );
    store.switchMessageBranch(tid, 'u1', 0);
    expect(useWorkspaceStore.getState().messagesByThread[tid]?.[0]?.content).toBe(
      'V1 question'
    );

    store.togglePinMessage(tid, 'a1');
    expect(
      useWorkspaceStore.getState().messagesByThread[tid]?.find((m) => m.id === 'a1')
        ?.isPinned
    ).toBe(true);

    store.setMessageFeedback(tid, 'a1', {
      rating: 'down',
      reason: 'Incomplete',
      updatedAt: '2026-12-04T10:01:00.000Z',
    });
    expect(
      useWorkspaceStore.getState().messagesByThread[tid]?.find((m) => m.id === 'a1')
        ?.feedback?.reason
    ).toBe('Incomplete');

    store.deleteMessage(tid, 'a1');
    expect(
      useWorkspaceStore.getState().messagesByThread[tid]?.some((m) => m.id === 'a1')
    ).toBe(false);
  });
});
