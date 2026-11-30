'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { getDownloadExtension } from '@/lib/ai/artifacts';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';
import type { UnifiedArtifact } from '@/types/ai';

export function ExportMenu({ artifact }: { artifact: UnifiedArtifact }) {
  const { setArtifactGoogleDocUrl } = useWorkspaceStore();
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  const exportText = artifact.content ?? artifact.mediaUrl ?? '';

  const handleCopy = async () => {
    if (!exportText) return;
    await navigator.clipboard.writeText(exportText);
    setCopied(true);
    toast.success('Copied artifact to clipboard');
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (!exportText) return;
    const ext = getDownloadExtension(artifact.artifactType, artifact.language);
    const slug = artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${slug || 'artifact'}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${slug || 'artifact'}.${ext}`);
  };

  const handleGoogleDocsExport = async () => {
    if (!exportText) return;
    setExporting(true);
    try {
      const res = await fetch('/api/export/google-docs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artifactId: artifact.id,
          title: artifact.title,
          content: exportText,
          artifactType: artifact.artifactType,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        googleDocUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.googleDocUrl) {
        throw new Error(data.error || 'Google Docs export failed');
      }
      setArtifactGoogleDocUrl(artifact.id, data.googleDocUrl);
      toast.success(data.message ?? 'Exported to Google Docs');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={() => void handleCopy()}
        disabled={!exportText}
        aria-label="Copy artifact"
        title="Copy artifact"
      >
        {copied ? (
          <Check className="size-3.5 text-emerald-500" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!exportText || exporting}
              aria-label="Export artifact"
              title="Export artifact"
            />
          }
        >
          {exporting ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Download className="size-3.5" />
          )}
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuLabel>Export Artifact</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleDownload} className="gap-2 text-xs">
            <Download className="size-3.5" />
            <span>
              Download .{getDownloadExtension(artifact.artifactType, artifact.language)}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void handleGoogleDocsExport()}
            className="gap-2 text-xs"
          >
            <FileText className="size-3.5" />
            <span>1-Click Google Docs Export</span>
          </DropdownMenuItem>
          {artifact.googleDocUrl && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() =>
                  window.open(
                    artifact.googleDocUrl!,
                    '_blank',
                    'noopener,noreferrer'
                  )
                }
                className="gap-2 text-xs text-primary"
              >
                <ExternalLink className="size-3.5" />
                <span>Open Google Doc</span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
