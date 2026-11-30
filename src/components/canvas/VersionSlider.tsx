'use client';

import { GitBranch, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedArtifact } from '@/types/ai';

export function VersionSlider({ artifact }: { artifact: UnifiedArtifact }) {
  const { selectArtifactVersion, restoreArtifactVersion } = useWorkspaceStore();
  const versions = artifact.versions ?? [];

  if (versions.length === 0) return null;

  const activeSnapshot =
    versions.find((v) => v.versionNumber === artifact.selectedVersion) ??
    versions[versions.length - 1];
  const isViewingOlder = artifact.selectedVersion < artifact.currentVersion;

  return (
    <div className="space-y-2 rounded-xl border border-border bg-background/60 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-1.5 font-medium">
          <GitBranch className="size-3.5 text-primary" />
          Version History
        </span>
        <Badge variant="secondary" className="font-mono text-[10px]">
          v{artifact.selectedVersion} / v{artifact.currentVersion}
        </Badge>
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
    </div>
  );
}
