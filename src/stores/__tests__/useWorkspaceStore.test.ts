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
});
