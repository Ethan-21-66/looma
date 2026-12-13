'use client';

import { useMemo, useState } from 'react';
import { BookmarkPlus, FileDiff, GitBranch, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { useShallow } from 'zustand/react/shallow';
import { computeLineDiff } from '@/lib/ai/diff';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedArtifact } from '@/types/ai';

export function VersionSlider({ artifact }: { artifact: UnifiedArtifact }) {
  const {
    selectArtifactVersion,
    restoreArtifactVersion,
    appendArtifactVersion,
  } = useWorkspaceStore(
    useShallow((s) => ({
      selectArtifactVersion: s.selectArtifactVersion,
      restoreArtifactVersion: s.restoreArtifactVersion,
      appendArtifactVersion: s.appendArtifactVersion,
    }))
  );
  const [showDiff, setShowDiff] = useState(false);
  const [checkpointName, setCheckpointName] = useState('');
  const versions = artifact.versions ?? [];

  const activeSnapshot =
    versions.find((v) => v.versionNumber === artifact.selectedVersion) ??
    versions[versions.length - 1];
  const baselineSnapshot =
    versions.find((v) => v.versionNumber === Math.max(1, artifact.selectedVersion - 1)) ??
    versions[0];
  const isViewingOlder = artifact.selectedVersion < artifact.currentVersion;

  const diff = useMemo(() => {
    if (!showDiff || !activeSnapshot || !baselineSnapshot) return null;
    if (activeSnapshot.versionNumber === baselineSnapshot.versionNumber) {
      return null;
    }
    return computeLineDiff(
      baselineSnapshot.content ?? '',
      activeSnapshot.content ?? ''
    );
  }, [showDiff, activeSnapshot, baselineSnapshot]);

  if (versions.length === 0) return null;

  return (
    <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          <GitBranch className="size-3.5 text-primary" />
          Version History
        </span>
        <div className="flex items-center gap-1.5">
          {versions.length > 1 && artifact.selectedVersion > 1 && (
            <button
              type="button"
              onClick={() => setShowDiff((v) => !v)}
              className={cn(
                'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors',
                showDiff
                  ? 'border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]'
                  : 'border-border text-muted-foreground hover:text-foreground'
              )}
            >
              <FileDiff className="size-2.5" />
              <span>Diff</span>
            </button>
          )}
          <Badge variant="secondary" className="font-mono text-[10px]">
            v{artifact.selectedVersion} / v{artifact.currentVersion}
          </Badge>
        </div>
      </div>

      {versions.length > 1 && (
        <input
          type="range"
          min={1}
          max={artifact.currentVersion}
          value={artifact.selectedVersion}
          onChange={(e) =>
            selectArtifactVersion(artifact.id, Number(e.target.value))
          }
          aria-label="Artifact version slider"
          className="w-full accent-primary"
        />
      )}

      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">
          {activeSnapshot?.promptNote ?? 'Snapshot'}
        </span>
        {isViewingOlder && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              restoreArtifactVersion(artifact.id, artifact.selectedVersion);
              toast.success(`Restored v${artifact.selectedVersion}`);
            }}
            className="h-6 shrink-0 gap-1 text-[10px]"
          >
            <RotateCcw className="size-3" />
            Restore v{artifact.selectedVersion}
          </Button>
        )}
      </div>

      {/* Named Checkpoint Creation */}
      <div className="flex items-center gap-1.5 pt-0.5">
        <Input
          value={checkpointName}
          onChange={(e) => setCheckpointName(e.target.value)}
          placeholder="Checkpoint name (e.g., Approved Hero)"
          aria-label="Checkpoint name"
          className="h-7 flex-1 text-[11px]"
        />
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={!checkpointName.trim()}
          onClick={() => {
            const note = checkpointName.trim();
            if (!note) return;
            appendArtifactVersion(artifact.id, {
              content: activeSnapshot?.content ?? artifact.content ?? '',
              promptNote: note,
            });
            setCheckpointName('');
            toast.success(`Saved checkpoint "${note}"`);
          }}
          className="h-7 shrink-0 gap-1 text-[10px]"
        >
          <BookmarkPlus className="size-3" />
          Save Checkpoint
        </Button>
      </div>

      {versions.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {versions.map((ver) => (
            <button
              key={ver.versionNumber}
              type="button"
              onClick={() => selectArtifactVersion(artifact.id, ver.versionNumber)}
              className={cn(
                'rounded-md border px-1.5 py-0.5 text-[10px] transition-colors',
                ver.versionNumber === artifact.selectedVersion
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-[var(--accent-primary)] font-medium'
                  : 'border-border text-muted-foreground hover:text-foreground'
              )}
            >
              v{ver.versionNumber}
              {ver.promptNote ? ` · ${ver.promptNote.slice(0, 18)}` : ''}
            </button>
          ))}
        </div>
      )}

      {diff && (
        <div className="max-h-44 overflow-auto rounded-lg border border-border bg-muted/40 p-2 font-mono text-[11px]">
          <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
            <span>
              v{baselineSnapshot?.versionNumber} → v{activeSnapshot?.versionNumber}
            </span>
            <span>
              +{diff.added} / −{diff.removed}
            </span>
          </div>
          {diff.lines.map((line, idx) => (
            <div
              key={idx}
              className={cn(
                'whitespace-pre-wrap px-1',
                line.kind === 'add' &&
                  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                line.kind === 'remove' &&
                  'bg-rose-500/15 text-rose-700 dark:text-rose-300'
              )}
            >
              {line.kind === 'add' ? '+' : line.kind === 'remove' ? '−' : ' '}{' '}
              {line.text || ' '}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
