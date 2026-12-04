'use client';

import { useState } from 'react';
import { Loader2, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { extractArtifactFromContent } from '@/lib/ai/artifacts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { ChatSSEEvent, UnifiedArtifact } from '@/types/ai';

export function CanvasEditor({ artifact }: { artifact: UnifiedArtifact }) {
  const {
    activeModel,
    demoPreviewMode,
    appendArtifactVersion,
    canvasSelectedSnippet,
    setCanvasSelectedSnippet,
  } = useWorkspaceStore();
  const [selectedText, setSelectedText] = useState('');
  const [instruction, setInstruction] = useState('');
  const [refining, setRefining] = useState(false);

  if (artifact.artifactType === 'image' || artifact.artifactType === 'video') {
    return null;
  }

  const content = artifact.content ?? '';
  const activeSelection = selectedText || canvasSelectedSnippet || '';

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
      toast.error(err instanceof Error ? err.message : 'Refinement failed');
    } finally {
      setRefining(false);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          <Wand2 className="size-3.5 text-primary" />
          Ask AI to edit selection
        </span>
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

      <Textarea
        value={content}
        onSelect={handleSelect}
        onChange={(e) =>
          appendArtifactVersion(artifact.id, {
            content: e.target.value,
            promptNote: 'Manual inline edit',
          })
        }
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
