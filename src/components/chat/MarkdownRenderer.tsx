'use client';

import { Fragment, useState } from 'react';
import { Check, Code2, Copy, Layers } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { ArtifactType } from '@/types/database';

type ParsedBlock =
  | { type: 'code'; language: string; content: string }
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; text: string };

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
            <span key={idx} className="font-medium text-[var(--accent-primary)]">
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

function renderInlineFormatting(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*]+\*\*|`[^`]+`|\$[^$\n]+\$|\[[^\]]+\]\(https?:\/\/[^)]+\)|\*[^*]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[var(--text-primary)]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--accent-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded border border-[var(--accent-primary)]/25 bg-[var(--accent-primary)]/5 px-1.5 py-0.5 font-mono text-[12px] text-[var(--accent-primary)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(part);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-[var(--accent-primary)] underline underline-offset-2 hover:opacity-85"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

function parseMarkdownBlocks(markdown: string): ParsedBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim() || 'text';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({
        type: 'code',
        language: lang,
        content: codeLines.join('\n'),
      });
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Markdown Table (| a | b |)
    if (
      line.trim().startsWith('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|/.test(lines[i + 1])
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());

      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push({ type: 'heading', level: 3, text: line.slice(4).trim() });
      i += 1;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push({ type: 'heading', level: 2, text: line.slice(3).trim() });
      i += 1;
      continue;
    }
    if (line.startsWith('# ')) {
      blocks.push({ type: 'heading', level: 1, text: line.slice(2).trim() });
      i += 1;
      continue;
    }

    if (line.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].startsWith('> ')) {
        quoteLines.push(lines[i].slice(2));
        i += 1;
      }
      blocks.push({ type: 'blockquote', text: quoteLines.join(' ') });
      continue;
    }

    if (/^[-*]\s+/.test(line.trimStart())) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trimStart())) {
        items.push(lines[i].trimStart().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    if (/^\d+\.\s+/.test(line.trimStart())) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trimStart())) {
        items.push(lines[i].trimStart().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trimStart().startsWith('```') &&
      !lines[i].startsWith('#') &&
      !lines[i].startsWith('> ') &&
      !lines[i].trim().startsWith('|') &&
      !/^[-*]\s+/.test(lines[i].trimStart()) &&
      !/^\d+\.\s+/.test(lines[i].trimStart())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
  }

  return blocks;
}

function CodeBlockCard({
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

export function MarkdownRenderer({
  content,
  onOpenInCanvas,
}: {
  content: string;
  onOpenInCanvas?: (params: {
    title: string;
    artifactType: ArtifactType;
    language: string;
    content: string;
  }) => void;
}) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className="space-y-3 text-sm leading-relaxed text-[var(--text-primary)]">
      {blocks.map((block, idx) => {
        if (block.type === 'code') {
          return (
            <CodeBlockCard
              key={idx}
              language={block.language}
              content={block.content}
              onOpenInCanvas={onOpenInCanvas}
            />
          );
        }

        if (block.type === 'heading') {
          if (block.level === 1) {
            return (
              <h1 key={idx} className="pt-1 text-base font-bold tracking-tight">
                {renderInlineFormatting(block.text)}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2 key={idx} className="pt-1 text-sm font-semibold">
                {renderInlineFormatting(block.text)}
              </h2>
            );
          }
          return (
            <h3
              key={idx}
              className="font-mono text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
            >
              {renderInlineFormatting(block.text)}
            </h3>
          );
        }

        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-[var(--accent-primary)]/60 pl-3 text-xs italic text-[var(--text-secondary)]"
            >
              {renderInlineFormatting(block.text)}
            </blockquote>
          );
        }

        if (block.type === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={idx}
              className={cn(
                'space-y-1 pl-5',
                block.ordered ? 'list-decimal' : 'list-disc'
              )}
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>{renderInlineFormatting(item)}</li>
              ))}
            </Tag>
          );
        }

        if (block.type === 'table') {
          return (
            <div
              key={idx}
              className="my-2 overflow-x-auto rounded-lg border border-[var(--border-hairline)]"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-[var(--bg-subtle)] font-semibold">
                  <tr>
                    {block.headers.map((header, hIdx) => (
                      <th
                        key={hIdx}
                        className="border-b border-[var(--border-hairline)] px-3 py-2"
                      >
                        {renderInlineFormatting(header)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="border-b border-[var(--border-hairline)] last:border-b-0"
                    >
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2">
                          {renderInlineFormatting(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        return (
          <p key={idx} className="whitespace-pre-wrap">
            {renderInlineFormatting(block.text)}
          </p>
        );
      })}
    </div>
  );
}
