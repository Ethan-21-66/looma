'use client';

import { useState } from 'react';
import {
  BookmarkPlus,
  Check,
  FileText,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { ModelInferencePreset } from '@/types/ai';

const EMPTY_PINS: Array<{
  id: string;
  title: string;
  content: string;
  createdAt: string;
}> = [];

const PRESET_LABELS: Array<{
  key: Exclude<ModelInferencePreset, 'custom'>;
  label: string;
  hint: string;
}> = [
  { key: 'precise', label: 'Precise', hint: 'T 0.1 · Analytical' },
  { key: 'balanced', label: 'Balanced', hint: 'T 0.7 · Everyday' },
  { key: 'creative', label: 'Creative', hint: 'T 1.0 · Exploratory' },
];

export function ContextParamsDrawer({
  threadId,
}: {
  threadId: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'context' | 'advanced'>('context');
  const [pinTitle, setPinTitle] = useState('');
  const [pinContent, setPinContent] = useState('');

  const {
    workspaces,
    activeWorkspaceId,
    threads,
    pinnedContexts,
    modelParams,
    updateWorkspace,
    updateThreadSystemPrompt,
    addPinnedContext,
    removePinnedContext,
    setModelParams,
    applyModelPreset,
  } = useWorkspaceStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      threads: s.threads,
      pinnedContexts: s.pinnedContextByThread[threadId] ?? EMPTY_PINS,
      modelParams: s.modelParams,
      updateWorkspace: s.updateWorkspace,
      updateThreadSystemPrompt: s.updateThreadSystemPrompt,
      addPinnedContext: s.addPinnedContext,
      removePinnedContext: s.removePinnedContext,
      setModelParams: s.setModelParams,
      applyModelPreset: s.applyModelPreset,
    }))
  );

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const activeThread = threads.find((t) => t.id === threadId);

  const [wsPromptDraft, setWsPromptDraft] = useState(
    activeWorkspace?.systemPrompt ?? ''
  );
  const [threadPromptDraft, setThreadPromptDraft] = useState(
    activeThread?.systemPrompt ?? ''
  );

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setWsPromptDraft(activeWorkspace?.systemPrompt ?? '');
      setThreadPromptDraft(activeThread?.systemPrompt ?? '');
    }
    setOpen(nextOpen);
  };

  const handleSavePrompts = async () => {
    if (activeWorkspace) {
      await updateWorkspace({
        id: activeWorkspace.id,
        systemPrompt: wsPromptDraft.trim() || null,
      });
    }
    if (threadId !== 'new' && activeThread) {
      updateThreadSystemPrompt(threadId, threadPromptDraft);
    }
    toast.success('System instructions updated');
  };

  const handleAddPin = () => {
    if (!pinContent.trim()) return;
    addPinnedContext(threadId, {
      title: pinTitle.trim() || 'Context Snippet',
      content: pinContent.trim(),
    });
    setPinTitle('');
    setPinContent('');
    toast.success('Pinned context added');
  };

  const pinnedTokens = pinnedContexts.reduce(
    (acc, p) => acc + Math.max(4, Math.ceil((p.title.length + p.content.length) / 4)),
    0
  );

  const presetLabel =
    modelParams.preset === 'custom'
      ? `T ${modelParams.temperature.toFixed(1)}`
      : modelParams.preset.charAt(0).toUpperCase() +
        modelParams.preset.slice(1);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  aria-label={`${presetLabel}${
                    pinnedContexts.length > 0
                      ? ` ${pinnedContexts.length} pin`
                      : ''
                  } — Context and Advanced Parameters`}
                  className="h-7 gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                />
              }
            >
              <SlidersHorizontal className="size-3 text-[var(--accent-primary)]" />
              <span className="hidden sm:inline">{presetLabel}</span>
              {pinnedContexts.length > 0 && (
                <Badge
                  variant="secondary"
                  className="h-4 bg-[var(--bg-surface)] px-1 font-mono text-[10px]"
                >
                  {pinnedContexts.length} pin
                </Badge>
              )}
            </PopoverTrigger>
          }
        />
        <TooltipContent side="top">
          System Prompts, Pinned Context &amp; Advanced Parameters
        </TooltipContent>
      </Tooltip>

      <PopoverContent
        align="end"
        side="top"
        className="w-[calc(100vw-2rem)] p-0 sm:w-[420px]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3.5 py-2.5">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            Context &amp; Inference Control
          </span>
          <div className="flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('context')}
              className={cn(
                'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                activeTab === 'context'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              )}
            >
              System &amp; Pins
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('advanced')}
              className={cn(
                'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                activeTab === 'advanced'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              )}
            >
              Parameters
            </button>
          </div>
        </div>

        {activeTab === 'context' ? (
          <div className="max-h-96 space-y-3 overflow-y-auto p-3.5 text-xs">
            {/* Workspace & Thread System Prompts */}
            <div className="space-y-1.5">
              <label className="block font-medium text-[var(--text-primary)]">
                Workspace System Prompt ({activeWorkspace?.name ?? 'Default'})
              </label>
              <Textarea
                value={wsPromptDraft}
                onChange={(e) => setWsPromptDraft(e.target.value)}
                rows={2}
                placeholder="Shared instructions injected across all threads in this workspace..."
                className="bg-[var(--bg-subtle)] text-xs"
              />
            </div>

            {threadId !== 'new' && activeThread && (
              <div className="space-y-1.5">
                <label className="block font-medium text-[var(--text-primary)]">
                  Thread System Prompt (this thread only)
                </label>
                <Textarea
                  value={threadPromptDraft}
                  onChange={(e) => setThreadPromptDraft(e.target.value)}
                  rows={2}
                  placeholder="Override or specialize instructions for this thread..."
                  className="bg-[var(--bg-subtle)] text-xs"
                />
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="button"
                size="xs"
                onClick={() => void handleSavePrompts()}
                className="h-7 gap-1 px-2.5 text-[11px]"
              >
                <Check className="size-3" />
                Save Instructions
              </Button>
            </div>

            {/* Pinned Context Snippets */}
            <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <FileText className="size-3.5 text-[var(--accent-primary)]" />
                  Pinned Context ({pinnedContexts.length})
                </span>
                {pinnedTokens > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                    ~{pinnedTokens} tok
                  </span>
                )}
              </div>

              {pinnedContexts.length > 0 && (
                <div className="space-y-1.5">
                  {pinnedContexts.map((pin) => (
                    <div
                      key={pin.id}
                      className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[var(--text-primary)]">
                          {pin.title}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--text-secondary)]">
                          {pin.content}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove pinned context ${pin.title}`}
                        onClick={() => removePinnedContext(threadId, pin.id)}
                        className="size-6 shrink-0 text-[var(--text-muted)] hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/50 p-2.5">
                <Input
                  value={pinTitle}
                  onChange={(e) => setPinTitle(e.target.value)}
                  placeholder="Snippet title (e.g., API Auth Spec)"
                  className="h-7 bg-[var(--bg-surface)] text-xs"
                />
                <Textarea
                  value={pinContent}
                  onChange={(e) => setPinContent(e.target.value)}
                  rows={2}
                  placeholder="Paste schema, style guide, or facts persisted across every turn..."
                  className="bg-[var(--bg-surface)] text-xs"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={!pinContent.trim()}
                    onClick={handleAddPin}
                    className="h-7 gap-1 text-[11px]"
                  >
                    <BookmarkPlus className="size-3 text-[var(--accent-primary)]" />
                    Pin Snippet
                  </Button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-3.5 text-xs">
            {/* Presets */}
            <div className="space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Presets
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {PRESET_LABELS.map((p) => {
                  const selected = modelParams.preset === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyModelPreset(p.key)}
                      className={cn(
                        'rounded-lg border p-2 text-left transition-colors',
                        selected
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
                      )}
                    >
                      <div className="font-semibold text-[var(--text-primary)]">
                        {p.label}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        {p.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Temperature */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="param-temp" className="font-medium">
                  Temperature
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {modelParams.temperature.toFixed(2)}
                </span>
              </div>
              <input
                id="param-temp"
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={modelParams.temperature}
                onChange={(e) =>
                  setModelParams({ temperature: Number(e.target.value) })
                }
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            {/* Max Output Tokens */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="param-max-tok" className="font-medium">
                  Max Output Tokens
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {modelParams.maxOutputTokens.toLocaleString()}
                </span>
              </div>
              <input
                id="param-max-tok"
                type="range"
                min={256}
                max={32768}
                step={256}
                value={modelParams.maxOutputTokens}
                onChange={(e) =>
                  setModelParams({ maxOutputTokens: Number(e.target.value) })
                }
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            {/* Top-P */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="param-top-p" className="font-medium">
                  Top-P (Nucleus Sampling)
                </label>
                <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                  {modelParams.topP.toFixed(2)}
                </span>
              </div>
              <input
                id="param-top-p"
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={modelParams.topP}
                onChange={(e) =>
                  setModelParams({ topP: Number(e.target.value) })
                }
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
