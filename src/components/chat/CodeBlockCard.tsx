'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import { useTheme } from 'next-themes';
import { Check, Code2, Copy, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sanitizeHtmlWithDomPurify } from '@/lib/security/sanitize';
import type { ArtifactType } from '@/types/database';

type ShikiHighlighterLike = {
  codeToHtml: (
    code: string,
    opts: { lang: string; theme: string }
  ) => string;
  loadLanguage?: (...langs: unknown[]) => Promise<void>;
  getLoadedLanguages?: () => string[];
};

let highlighterPromise: Promise<ShikiHighlighterLike> | null = null;

const LANG_IMPORTERS: Record<string, () => Promise<unknown>> = {
  typescript: () => import('@shikijs/langs/typescript'),
  ts: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  js: () => import('@shikijs/langs/javascript'),
  jsx: () => import('@shikijs/langs/jsx'),
  python: () => import('@shikijs/langs/python'),
  py: () => import('@shikijs/langs/python'),
  json: () => import('@shikijs/langs/json'),
  sql: () => import('@shikijs/langs/sql'),
  bash: () => import('@shikijs/langs/bash'),
  sh: () => import('@shikijs/langs/bash'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  markdown: () => import('@shikijs/langs/markdown'),
  md: () => import('@shikijs/langs/markdown'),
  yaml: () => import('@shikijs/langs/yaml'),
  yml: () => import('@shikijs/langs/yaml'),
  rust: () => import('@shikijs/langs/rust'),
  rs: () => import('@shikijs/langs/rust'),
  go: () => import('@shikijs/langs/go'),
};

const LANG_CANONICAL: Record<string, string> = {
  ts: 'typescript',
  js: 'javascript',
  py: 'python',
  sh: 'bash',
  md: 'markdown',
  yml: 'yaml',
  rs: 'rust',
};

async function getShikiHighlighter(): Promise<ShikiHighlighterLike> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
        await Promise.all([
          import('shiki/core'),
          import('shiki/engine/javascript'),
        ]);
      const [githubDark, githubLight, tsLang, jsLang, jsonLang, bashLang] =
        await Promise.all([
          import('@shikijs/themes/github-dark'),
          import('@shikijs/themes/github-light'),
          import('@shikijs/langs/typescript'),
          import('@shikijs/langs/javascript'),
          import('@shikijs/langs/json'),
          import('@shikijs/langs/bash'),
        ]);

      return createHighlighterCore({
        themes: [githubDark.default, githubLight.default],
        langs: [tsLang.default, jsLang.default, jsonLang.default, bashLang.default],
        engine: createJavaScriptRegexEngine(),
      }) as unknown as ShikiHighlighterLike;
    })();
  }
  return highlighterPromise;
}

function CodeBlockCardImpl({
  language,
  content,
  onOpenInCanvas,
}: {
  language: string;
  content: string;
  onOpenInCanvas?: (params: {
    title: string;
    artifactType: ArtifactType;
    language: string;
    content: string;
  }) => void;
}) {
  const { resolvedTheme } = useTheme();
  const [copied, setCopied] = useState(false);
  const [shikiHtml, setShikiHtml] = useState<string | null>(null);

  const lines = useMemo(() => content.split('\n'), [content]);
  const showLineNumbers = lines.length > 10;
  const normalizedLang = language.toLowerCase().trim() || 'text';
  const themeName = resolvedTheme === 'light' ? 'github-light' : 'github-dark';

  useEffect(() => {
    let cancelled = false;
    if (!content) return;

    const canonical = LANG_CANONICAL[normalizedLang] ?? normalizedLang;
    if (!LANG_IMPORTERS[normalizedLang] && !['text', 'plaintext'].includes(canonical)) {
      return;
    }

    void (async () => {
      try {
        const highlighter = await getShikiHighlighter();
        const loaded = highlighter.getLoadedLanguages?.() ?? [];
        const importer = LANG_IMPORTERS[normalizedLang];
        if (importer && !loaded.includes(canonical) && highlighter.loadLanguage) {
          const mod = (await importer()) as { default: unknown };
          await highlighter.loadLanguage(mod.default);
        }
        const safeLang =
          highlighter.getLoadedLanguages?.().includes(canonical)
            ? canonical
            : 'text';
        const rawHtml = highlighter.codeToHtml(content, {
          lang: safeLang,
          theme: themeName,
        });
        const cleanHtml = sanitizeHtmlWithDomPurify(rawHtml);
        if (!cancelled) {
          setShikiHtml(cleanHtml);
        }
      } catch {
        if (!cancelled) {
          setShikiHtml(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [content, normalizedLang, themeName]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const inferType = (): ArtifactType => {
    if (normalizedLang === 'mermaid') return 'diagram';
    if (normalizedLang === 'html') return 'html';
    return 'code';
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px]">
        <span className="flex items-center gap-2 font-mono uppercase tracking-wider text-[var(--text-secondary)]">
          <Code2 className="size-3.5 text-[var(--accent-primary)]" />
          <span>{language}</span>
          {showLineNumbers && (
            <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] lowercase text-[var(--text-muted)]">
              {lines.length} lines
            </span>
          )}
        </span>
        <div className="flex items-center gap-1">
          {onOpenInCanvas && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label="Open code snippet in Living Canvas"
              onClick={() =>
                onOpenInCanvas({
                  title: `${language.toUpperCase()} Snippet`,
                  artifactType: inferType(),
                  language,
                  content,
                })
              }
              className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Layers className="size-3 text-[var(--accent-primary)]" />
              Open in Canvas
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label="Copy code snippet"
            onClick={() => void handleCopy()}
            className="h-6 gap-1 px-2 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {copied ? (
              <>
                <Check
                  className="size-3"
                  style={{ color: 'var(--status-live)' }}
                />
                Copied
              </>
            ) : (
              <>
                <Copy className="size-3" />
                Copy
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
        {showLineNumbers ? (
          <div className="flex items-start">
            <div
              aria-hidden="true"
              className="select-none border-r border-[var(--border-hairline)] pr-3 text-right text-[11px] leading-relaxed tabular-nums text-[var(--text-muted)]"
            >
              {lines.map((_, idx) => (
                <div key={idx}>{idx + 1}</div>
              ))}
            </div>
            <div className="min-w-0 flex-1 pl-3">
              {shikiHtml ? (
                <div
                  className="[&>pre]:!m-0 [&>pre]:!bg-transparent [&>pre]:!p-0 [&>pre]:!font-mono [&>pre]:!text-xs [&>pre]:!leading-relaxed"
                  dangerouslySetInnerHTML={{ __html: shikiHtml }}
                />
              ) : (
                <pre className="m-0">
                  <code>{content}</code>
                </pre>
              )}
            </div>
          </div>
        ) : shikiHtml ? (
          <div
            className="[&>pre]:!m-0 [&>pre]:!bg-transparent [&>pre]:!p-0 [&>pre]:!font-mono [&>pre]:!text-xs [&>pre]:!leading-relaxed"
            dangerouslySetInnerHTML={{ __html: shikiHtml }}
          />
        ) : (
          <pre className="m-0">
            <code>{content}</code>
          </pre>
        )}
      </div>
    </div>
  );
}

export const CodeBlockCard = memo(CodeBlockCardImpl);
