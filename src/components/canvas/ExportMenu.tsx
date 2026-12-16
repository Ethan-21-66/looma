'use client';

import { useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Link2,
  Loader2,
  Printer,
} from 'lucide-react';
import { toast } from 'sonner';
import { toUserFriendlyError } from '@/lib/ai/error-classify';
import { getDownloadExtension } from '@/lib/ai/artifacts';
import { buildZipBlob } from '@/lib/ai/zip';
import { buildApaPrintHtml, buildDocxBlob } from '@/lib/canvas/markdown-html';
import { escapeHtml } from '@/lib/security/sanitize';
import { copyTextSafe } from '@/lib/utils';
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
  const setArtifactGoogleDocUrl = useWorkspaceStore(
    (s) => s.setArtifactGoogleDocUrl
  );
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  const exportText = artifact.content ?? artifact.mediaUrl ?? '';
  const safeSlug =
    artifact.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'document';

  const handleCopy = async () => {
    if (!exportText) return;
    const ok = await copyTextSafe(exportText);
    if (!ok) {
      toast.error('Clipboard blocked by browser — select text to copy');
      return;
    }
    setCopied(true);
    toast.success('Copied artifact to clipboard');
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = (extOverride?: string) => {
    if (!exportText) return;
    const ext =
      extOverride ??
      getDownloadExtension(artifact.artifactType, artifact.language);
    const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeSlug}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${safeSlug}.${ext}`);
  };

  const handleDownloadDocx = () => {
    if (!exportText) return;
    const blob = buildDocxBlob(artifact.title, exportText);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeSlug}.docx`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Exported ${safeSlug}.docx`);
  };

  const handleDownloadZip = () => {
    const ext = getDownloadExtension(artifact.artifactType, artifact.language);
    const files =
      artifact.files && artifact.files.length > 0
        ? artifact.files.map((f) => ({ name: f.path, content: f.content }))
        : [{ name: `${safeSlug}.${ext}`, content: exportText }];
    const zipBlob = buildZipBlob(files);
    const url = URL.createObjectURL(zipBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeSlug}.zip`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${safeSlug}.zip`);
  };

  const handleCopyShareLink = async () => {
    if (!exportText) return;
    try {
      const res = await fetch('/api/artifacts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artifactId: artifact.id, shareEnabled: true }),
      });
      if (res.ok) {
        const data = (await res.json()) as { shareToken?: string | null };
        if (data.shareToken) {
          const shareUrl = `${window.location.origin}/workspace?sharedArtifact=${encodeURIComponent(data.shareToken)}`;
          await copyTextSafe(shareUrl);
          toast.success('Copied server-backed artifact share link');
          return;
        }
      }
    } catch {
      // Fallback to URL-encoded snapshot below if offline
    }
    const payload = JSON.stringify({
      title: artifact.title,
      artifactType: artifact.artifactType,
      language: artifact.language,
      content: exportText.slice(0, 12_000),
    });
    const encoded = btoa(unescape(encodeURIComponent(payload)));
    const shareUrl = `${window.location.origin}/workspace?sharedArtifact=${encoded}`;
    await copyTextSafe(shareUrl);
    toast.success('Copied shareable artifact link');
  };

  const handleCopyEmbedSnippet = async () => {
    if (!exportText) return;
    const safeSrcDoc = escapeHtml(exportText);
    const snippet = `<iframe title="${escapeHtml(artifact.title)}" sandbox="allow-scripts" srcdoc="${safeSrcDoc}" style="width:100%;min-height:420px;border:1px solid #e5e7eb;border-radius:12px;"></iframe>`;
    await copyTextSafe(snippet);
    toast.success('Copied embed <iframe> snippet');
  };

  const handlePrintPdf = () => {
    if (!exportText) return;
    const printableHtml =
      artifact.artifactType === 'html'
        ? `<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:;"><title>${escapeHtml(artifact.title)}</title></head><body style="padding:24px;font-family:system-ui,sans-serif;">${exportText}</body></html>`
        : buildApaPrintHtml(artifact.title, exportText, artifact.artifactType);

    // Hidden iframe print works reliably in Safari macOS and Windows Chrome without popup blockers
    const printFrame = document.createElement('iframe');
    if (artifact.artifactType === 'html') {
      printFrame.setAttribute('sandbox', 'allow-modals');
    }
    printFrame.setAttribute('title', `Print ${artifact.title}`);
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    printFrame.onload = () => {
      try {
        printFrame.contentWindow?.focus();
        printFrame.contentWindow?.print();
      } catch {
        if (artifact.artifactType === 'html') {
          toast.error('Print blocked by browser sandbox; use Download HTML instead');
        } else {
          const win = window.open('', '_blank', 'width=900,height=760');
          if (win) {
            win.document.write(printableHtml);
            win.document.close();
            win.focus();
            win.print();
          } else {
            toast.error('Allow popups to print or save as PDF');
          }
        }
      } finally {
        window.setTimeout(() => {
          printFrame.remove();
        }, 2000);
      }
    };
    printFrame.srcdoc = printableHtml;
    document.body.appendChild(printFrame);
  };

  const handleExportPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 760;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#c8702a';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(artifact.title, 40, 56);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '15px ui-monospace, monospace';
    const lines = exportText.split('\n').slice(0, 28);
    lines.forEach((line, i) => {
      ctx.fillText(line.slice(0, 110), 40, 102 + i * 22);
    });
    const pngUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `${safeSlug}.png`;
    link.click();
    toast.success(`Exported ${safeSlug}.png`);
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
      const friendly = toUserFriendlyError(err);
      toast.error(friendly.title, { description: friendly.description });
    } finally {
      setExporting(false);
    }
  };

  const nativeExt = getDownloadExtension(
    artifact.artifactType,
    artifact.language
  );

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
              variant="outline"
              size="xs"
              disabled={!exportText || exporting}
              aria-label="Export artifact"
              title="Export document (PDF, DOCX, MD)"
              className="h-7 gap-1 border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 text-[11px] font-medium"
            />
          }
        >
          {exporting ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <Download className="size-3" />
          )}
          <span>Export</span>
          <ChevronDown className="size-3 opacity-70" />
        </DropdownMenuTrigger>

        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>Export Document</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handlePrintPdf} className="gap-2 text-xs">
            <Printer className="size-3.5 text-[var(--accent-primary)]" />
            <span>Export → PDF (Print / Save PDF)</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleDownloadDocx} className="gap-2 text-xs">
            <FileText className="size-3.5 text-[var(--accent-primary)]" />
            <span>Export → Word (.docx)</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => handleDownload(nativeExt === 'md' ? 'md' : undefined)}
            className="gap-2 text-xs"
          >
            <Download className="size-3.5" />
            <span>
              {nativeExt === 'md'
                ? 'Export → Markdown (.md)'
                : `Download .${nativeExt}`}
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleDownloadZip} className="gap-2 text-xs">
            <Archive className="size-3.5" />
            <span>Download ZIP Bundle (.zip)</span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleExportPng} className="gap-2 text-xs">
            <FileImage className="size-3.5" />
            <span>Export PNG Snapshot</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => void handleCopyShareLink()}
            className="gap-2 text-xs"
          >
            <Link2 className="size-3.5" />
            <span>Copy Share Link</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => void handleCopyEmbedSnippet()}
            className="gap-2 text-xs"
          >
            <Code2 className="size-3.5" />
            <span>Copy Embed &lt;iframe&gt;</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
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
