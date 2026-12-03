'use client';

import { Fragment, memo, useState } from 'react';
import { Check, Code2, Copy, Layers } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ArtifactType } from '@/types/database';

const CODE_TOKEN_REGEX =
  /(\/\/[^\n]*|#[^\n]*|"[^"\n]*"|'[^'\n]*'|`[^`\n]*`|\b(?:const|let|var|function|return|import|export|from|type|interface|async|await|if|else|for|while|class|extends|new|try|catch|throw|default|true|false|null|undefined|def|elif|SELECT|FROM|WHERE|INSERT|INTO|VALUES)\b|\b\d+(?:\.\d+)?\b)/g;

const CODE_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'function',
  'return',
  'import',
  'export',
  'from',
  'type',
  'interface',
  'async',
  'await',
  'if',
  'else',
  'for',
  'while',
  'class',
  'extends',
  'new',
  'try',
  'catch',
  'throw',
  'default',
  'true',
  'false',
  'null',
  'undefined',
  'def',
  'elif',
  'SELECT',
  'FROM',
  'WHERE',
  'INSERT',
  'INTO',
  'VALUES',
]);

function highlightCodeLine(line: string, lineIdx: number): React.ReactNode {
  const parts = line.split(CODE_TOKEN_REGEX);
  return (
    <Fragment key={lineIdx}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith('//') || part.startsWith('#')) {
          return (
            <span key={idx} className="italic text-[var(--text-muted)]">
              {part}
            </span>
          );
        }
        if (
          (part.startsWith('"') && part.endsWith('"')) ||
          (part.startsWith("'") && part.endsWith("'")) ||
          (part.startsWith('`') && part.endsWith('`'))
        ) {
          return (
            <span
              key={idx}
              className="text-emerald-700 dark:text-emerald-400"
            >
              {part}
            </span>
          );
        }
        if (CODE_KEYWORDS.has(part)) {
          return (
            <span
              key={idx}
              className="font-medium text-[var(--accent-primary)]"
            >
              {part}
            </span>
          );
        }
        if (/^\d+(?:\.\d+)?$/.test(part)) {
          return (
            <span key={idx} className="text-amber-700 dark:text-amber-300">
              {part}
            </span>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      })}
      {'\n'}
    </Fragment>
  );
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
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const inferType = (): ArtifactType => {
    const lower = language.toLowerCase();
    if (lower === 'mermaid') return 'diagram';
    if (lower === 'html') return 'html';
    return 'code';
  };

  const lines = content.split('\n');

  return (
    <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/75">
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px]">
        <span className="flex items-center gap-1.5 font-mono uppercase tracking-wider text-[var(--text-secondary)]">
          <Code2 className="size-3.5 text-[var(--accent-primary)]" />
          {language}
        </span>
        <div className="flex items-center gap-1">
          {onOpenInCanvas && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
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
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[var(--text-primary)]">
        <code>{lines.map((line, idx) => highlightCodeLine(line, idx))}</code>
      </pre>
    </div>
  );
}

export const CodeBlockCard = memo(CodeBlockCardImpl);
