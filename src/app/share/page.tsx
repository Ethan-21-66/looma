'use client';

import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ExternalLink, Lock, MessageSquare } from 'lucide-react';
import { decodeThreadSharePayload } from '@/lib/ai/share';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';

function ShareViewerInner() {
  const params = useSearchParams();
  const encoded = params.get('d') ?? '';
  const shared = encoded ? decodeThreadSharePayload(encoded) : null;

  if (!shared) {
    return (
      <div className="mx-auto flex max-w-xl flex-1 flex-col items-center justify-center p-8 text-center">
        <Lock className="mb-3 size-8 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Shared Thread Unavailable</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          This read-only snapshot link is invalid or truncated. Ask the sender for
          an updated link from Looma.
        </p>
        <Button
          nativeButton={false}
          variant="outline"
          size="sm"
          render={<Link href="/" />}
          className="mt-4 gap-1.5"
        >
          <ArrowLeft className="size-3.5" />
          Open Looma Studio
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-[var(--accent-primary)]" />
            <h1 className="truncate text-base font-semibold">{shared.title}</h1>
            <Badge variant="secondary" className="font-mono text-[10px]">
              Read-Only Snapshot
            </Badge>
          </div>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            Shared {new Date(shared.sharedAt).toLocaleString()} ·{' '}
            {shared.messages.length} messages
          </p>
        </div>

        <Button
          nativeButton={false}
          size="sm"
          render={<Link href="/" />}
          className="gap-1.5 text-xs"
        >
          <span>Open Looma</span>
          <ExternalLink className="size-3.5" />
        </Button>
      </header>

      <div className="space-y-4">
        {shared.messages.map((msg, idx) => (
          <article
            key={idx}
            className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
          >
            <div className="mb-2 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5 font-mono text-[11px] text-muted-foreground">
              <span className="font-semibold text-[var(--text-primary)]">
                {msg.role === 'user'
                  ? 'User'
                  : msg.modelId
                    ? `Assistant (${msg.modelId})`
                    : 'Assistant'}
              </span>
              {msg.createdAt && (
                <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
              )}
            </div>
            <MarkdownRenderer content={msg.content} />
          </article>
        ))}
      </div>
    </div>
  );
}

export default function ShareThreadPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground">
          Loading shared thread snapshot...
        </div>
      }
    >
      <ShareViewerInner />
    </Suspense>
  );
}
