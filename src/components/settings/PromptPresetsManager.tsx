'use client';

import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { PromptPresetItem } from '@/types/ai';

export function PromptPresetsManager() {
  const {
    promptPresets,
    addPromptPreset,
    updatePromptPreset,
    duplicatePromptPreset,
    deletePromptPreset,
    reorderPromptPreset,
  } = useWorkspaceStore(
    useShallow((s) => ({
      promptPresets: s.promptPresets,
      addPromptPreset: s.addPromptPreset,
      updatePromptPreset: s.updatePromptPreset,
      duplicatePromptPreset: s.duplicatePromptPreset,
      deletePromptPreset: s.deletePromptPreset,
      reorderPromptPreset: s.reorderPromptPreset,
    }))
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [command, setCommand] = useState('/');
  const [mode, setMode] = useState<'chat' | 'compare'>('chat');
  const [prompt, setPrompt] = useState('');

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCommand('/');
    setMode('chat');
    setPrompt('');
  };

  const handleEdit = (preset: PromptPresetItem) => {
    setEditingId(preset.id);
    setTitle(preset.title);
    setCommand(preset.command);
    setMode(preset.mode);
    setPrompt(preset.prompt);
  };

  const handleSave = () => {
    if (!title.trim() || !prompt.trim()) return;
    if (editingId) {
      updatePromptPreset(editingId, { title, command, mode, prompt });
      toast.success('Updated prompt preset');
    } else {
      addPromptPreset({ title, command, mode, prompt });
      toast.success('Created prompt preset');
    }
    resetForm();
  };

  const list = promptPresets ?? [];

  return (
    <div className="space-y-4">
      <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-4">
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Sparkles className="size-3.5 text-[var(--accent-primary)]" />
          <span>{editingId ? 'Edit Prompt Preset' : 'New Prompt Preset'}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (e.g., Security Audit)"
            aria-label="Preset title"
            className="h-8 text-xs"
          />
          <Input
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder="/audit"
            aria-label="Preset slash command"
            className="h-8 font-mono text-xs"
          />
          <select
            aria-label="Preset target mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'chat' | 'compare')}
            className="h-8 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs"
          >
            <option value="chat">Chat Mode</option>
            <option value="compare">Compare Mode</option>
          </select>
        </div>
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Write reusable template text. Use {{variable}} placeholders for interactive fill-in prompts..."
          rows={3}
          aria-label="Preset prompt template"
          className="text-xs"
        />
        <div className="flex justify-end gap-2">
          {editingId && (
            <Button type="button" size="xs" variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            disabled={!title.trim() || !prompt.trim()}
            onClick={handleSave}
            className="h-7 gap-1 text-xs"
          >
            <Plus className="size-3" />
            {editingId ? 'Save Changes' : 'Add Preset'}
          </Button>
        </div>
      </div>

      <div className="space-y-2">
        {list.map((preset, idx) => (
          <div
            key={preset.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2.5"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-xs font-semibold">
                  {preset.title}
                </span>
                <kbd className="rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10px]">
                  {preset.command}
                </kbd>
                <span className="font-mono text-[10px] uppercase text-[var(--text-muted)]">
                  {preset.mode}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-[var(--text-secondary)]">
                {preset.prompt}
              </p>
            </div>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={idx === 0}
                onClick={() => reorderPromptPreset(preset.id, 'up')}
                aria-label={`Move ${preset.title} up`}
              >
                <ArrowUp className="size-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={idx === list.length - 1}
                onClick={() => reorderPromptPreset(preset.id, 'down')}
                aria-label={`Move ${preset.title} down`}
              >
                <ArrowDown className="size-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => handleEdit(preset)}
                aria-label={`Edit ${preset.title}`}
              >
                <Pencil className="size-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => duplicatePromptPreset(preset.id)}
                aria-label={`Duplicate ${preset.title}`}
              >
                <Copy className="size-3" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => deletePromptPreset(preset.id)}
                aria-label={`Delete ${preset.title}`}
                className="text-destructive hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
