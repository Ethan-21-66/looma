'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowUpRight, Lock, MessageSquare, Paperclip } from 'lucide-react';
import { decodeThreadSharePayload } from '@/lib/ai/share';
import { LoomaMark } from '@/components/shell/LoomaMark';
import { Badge } from '@/components/ui/badge';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import type { AttachmentRef } from '@/types/ai';

interface SharedSnapshotView {
  title: string;
  sharedAt: string;
  includeAttachments?: boolean;
  messages: Array<{
    role: 'user' | 'assistant' | 'system';
    content: string;
    modelId?: string | null;
    createdAt?: string;
    attachments?: AttachmentRef[];
  }>;
}

function ShareViewerInner() {
  const params = useSearchParams();
  const encoded = params.get('d') ?? '';
  const token = params.get('token') ?? '';
  const decodedLocal = encoded ? decodeThreadSharePayload(encoded) : null;

  const [remoteSnapshot, setRemoteSnapshot] =
    useState<SharedSnapshotView | null>(null);
  const [loadedToken, setLoadedToken] = useState<string>('');
  const loadingToken = Boolean(token) && loadedToken !== token;

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`/api/threads/share?token=${encodeURIComponent(token)}`)
      .then((res) =>
        res.ok ? (res.json() as Promise<SharedSnapshotView>) : null
      )
      .then((data) => {
        if (active) {
          setRemoteSnapshot(data);
          setLoadedToken(token);
        }
      })
      .catch(() => {
        if (active) setLoadedToken(token);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const shared: SharedSnapshotView | null = remoteSnapshot ?? decodedLocal;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2.5 text-sm font-semibold tracking-tight text-[var(--text-primary)]"
          >
            <LoomaMark className="size-6" />
            <span>Looma</span>
          </Link>

          <Link
            href="/workspace"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] sm:min-h-[36px]"
          >
            <span>Open Console</span>
            <ArrowUpRight className="size-3.5" />
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-8 sm:px-6">
        {loadingToken ? (
          <div className="flex flex-1 items-center justify-center p-8 font-mono text-xs text-[var(--text-muted)]">
            Loading shared thread snapshot…
          </div>
        ) : !shared ? (
          <div className="mx-auto my-auto w-full max-w-md rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-8 text-center">
            <Lock className="mx-auto mb-3 size-6 text-[var(--text-muted)]" />
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[var(--text-muted)]">
              SNAPSHOT · UNAVAILABLE
            </p>
            <h1 className="mt-2 text-lg font-semibold text-[var(--text-primary)]">
              Shared thread unavailable
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-secondary)]">
              This read-only snapshot link is invalid, revoked, or truncated.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <Link
                href="/workspace"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] bg-[var(--accent-fill-strong)] px-4 text-xs font-medium text-[var(--accent-ink)]"
              >
                <span>Open Console</span>
                <ArrowUpRight className="size-3.5" />
              </Link>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-4 text-xs font-medium text-[var(--text-primary)]"
              >
                <ArrowLeft className="size-3.5" />
                <span>Home</span>
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <MessageSquare className="size-4 shrink-0 text-[var(--accent-primary)]" />
                  <h1 className="truncate text-base font-semibold text-[var(--text-primary)]">
                    {shared.title}
                  </h1>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    Read-Only Snapshot
                  </Badge>
                </div>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  Shared {new Date(shared.sharedAt).toLocaleString()} ·{' '}
                  {shared.messages.length} messages
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {shared.messages.map((msg, idx) => (
                <article
                  key={idx}
                  className="rounded-[14px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
                >
                  <div className="mb-2.5 flex items-center justify-between border-b border-[var(--border-hairline)] pb-2 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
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
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-[var(--border-hairline)] pt-2">
                      {msg.attachments.map((att, attIdx) => (
                        <span
                          key={`${att.name}-${attIdx}`}
                          className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                        >
                          <Paperclip className="size-2.5" />
                          {att.name}
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function ShareThreadPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-8 font-mono text-xs text-[var(--text-muted)]">
          Loading shared thread snapshot…
        </div>
      }
    >
      <ShareViewerInner />
    </Suspense>
  );
}
