'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, Save, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { ChatSSEEvent, UnifiedArtifact } from '@/types/ai';

const EDITOR_COMMIT_DEBOUNCE_MS = 1500;

export function CanvasEditor({ artifact }: { artifact: UnifiedArtifact }) {
  const {
    activeModel,
    demoPreviewMode,
    appendArtifactVersion,
    canvasSelectedSnippet,
    setCanvasSelectedSnippet,
  } = useWorkspaceStore(
    useShallow((s) => ({
      activeModel: s.activeModel,
      demoPreviewMode: s.demoPreviewMode,
      appendArtifactVersion: s.appendArtifactVersion,
      canvasSelectedSnippet: s.canvasSelectedSnippet,
      setCanvasSelectedSnippet: s.setCanvasSelectedSnippet,
    }))
  );
  const [selectedText, setSelectedText] = useState('');
  const [instruction, setInstruction] = useState('');
  const [refining, setRefining] = useState(false);

  const serverContent = artifact.content ?? '';
  const artifactRevisionKey = `${artifact.id}:${artifact.currentVersion}:${artifact.selectedVersion ?? artifact.currentVersion}`;
  const [draftState, setDraftState] = useState<{
    key: string;
    text: string;
  }>(() => ({ key: artifactRevisionKey, text: serverContent }));

  const draftText =
    draftState.key === artifactRevisionKey ? draftState.text : serverContent;
  const isDirty = draftText !== serverContent;
  const commitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current !== null) {
        window.clearTimeout(commitTimerRef.current);
      }
    };
  }, [artifactRevisionKey]);

  if (artifact.artifactType === 'image' || artifact.artifactType === 'video') {
    return null;
  }

  const content = serverContent;
  const activeSelection = selectedText || canvasSelectedSnippet || '';

  const commitDraftSnapshot = (nextText: string, note = 'Manual inline edit') => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    if (nextText === (artifact.content ?? '')) return;
    appendArtifactVersion(artifact.id, {
      content: nextText,
      promptNote: note,
    });
  };

  const handleEditorChange = (nextValue: string) => {
    setDraftState({ key: artifactRevisionKey, text: nextValue });
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      if (nextValue !== (artifact.content ?? '')) {
        appendArtifactVersion(artifact.id, {
          content: nextValue,
          promptNote: 'Manual inline edit',
        });
      }
    }, EDITOR_COMMIT_DEBOUNCE_MS);
  };

  const handleSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    const target = e.currentTarget;
    const selection = target.value
      .slice(target.selectionStart, target.selectionEnd)
      .trim();
    if (selection.length > 0) {
      setSelectedText(selection.slice(0, 240));
    }
  };

  const handleRefine = async () => {
    const trimmed = instruction.trim();
    if (!trimmed) return;

    setRefining(true);
    try {
      const prompt = [
        `Refine the following ${artifact.artifactType} artifact (${artifact.title}).`,
        activeSelection
          ? `Focus specifically on this highlighted selection:\n"""\n${activeSelection}\n"""`
          : '',
        `Instruction: ${trimmed}`,
        `Current full content:\n\`\`\`${artifact.language ?? ''}\n${content}\n\`\`\``,
        'Return the complete updated artifact in a single fenced code block.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadId: artifact.threadId,
          modelId: activeModel,
          messages: [{ role: 'user', content: prompt }],
          demoPreviewMode,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Refinement failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let replyText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const line = frame.split('\n').find((l) => l.startsWith('data: '));
          if (!line) continue;
          const evt = JSON.parse(line.slice(6)) as ChatSSEEvent;
          if (evt.type === 'delta') {
            replyText += evt.text;
          }
        }
      }

      const extracted = extractArtifactFromContent(replyText);
      const nextContent =
        extracted?.content ??
        (replyText.includes('_(local dev stream')
          ? `${content}\n\n// Refined (${trimmed})`
          : replyText.trim() || content);

      appendArtifactVersion(artifact.id, {
        content: nextContent,
        promptNote: trimmed,
      });
      setInstruction('');
      setSelectedText('');
      setCanvasSelectedSnippet(null);
      toast.success(`Saved snapshot v${artifact.currentVersion + 1}`);
    } catch (err) {
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, { description: friendly.description });
    } finally {
      setRefining(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          <Wand2 className="size-3.5 text-primary" />
          Ask AI to edit selection
        </span>
        <div className="flex items-center gap-2">
          {isDirty && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => commitDraftSnapshot(draftText)}
              className="h-6 gap-1 px-2 font-mono text-[10px] text-[var(--accent-text)]"
            >
              <Save className="size-3" />
              Save snapshot
            </Button>
          )}
          {activeSelection && (
            <button
              type="button"
              onClick={() => {
                setSelectedText('');
                setCanvasSelectedSnippet(null);
              }}
              title="Clear selection"
              className="max-w-[180px] truncate font-mono text-[10px] text-primary hover:underline"
            >
              Selected: “{activeSelection}” ×
            </button>
          )}
        </div>
      </div>

      <Textarea
        value={draftText}
        onSelect={handleSelect}
        onChange={(e) => handleEditorChange(e.target.value)}
        onBlur={() => commitDraftSnapshot(draftText)}
        rows={4}
        aria-label="Artifact source editor"
        className="font-mono text-xs"
      />

      <div className="flex items-center gap-2">
        <Input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder="Highlight code above or type an AI refinement..."
          aria-label="Refinement instruction"
          className="h-8 text-xs"
        />
        <Button
          type="button"
          size="sm"
          disabled={refining || !instruction.trim()}
          onClick={() => void handleRefine()}
          className="h-8 shrink-0 gap-1.5 text-xs"
        >
          {refining ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          Refine
        </Button>
      </div>
    </div>
  );
}
