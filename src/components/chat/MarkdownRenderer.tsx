'use client';

import { Fragment, memo, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { sanitizeHtmlWithDomPurify } from '@/lib/security/sanitize';
import { cn } from '@/lib/utils';
import { LocalErrorBoundary } from '@/components/shared/LocalErrorBoundary';
import type { ArtifactType } from '@/types/database';

const DynamicCodeBlockCard = dynamic(
  () => import('./CodeBlockCard').then((m) => m.CodeBlockCard),
  {
    ssr: false,
    loading: () => (
      <div className="my-2.5 h-24 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
    ),
  }
);

const DynamicMermaidBlock = dynamic(
  () => import('./MermaidBlock').then((m) => m.MermaidBlock),
  {
    ssr: false,
    loading: () => (
      <div className="my-2.5 h-32 animate-pulse rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]" />
    ),
  }
);

type ParsedBlock =
  | { type: 'code'; language: string; content: string; closed: boolean }
  | { type: 'math'; content: string }
  | { type: 'hr' }
  | { type: 'heading'; level: 1 | 2 | 3; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'tasklist'; items: Array<{ checked: boolean; text: string }> }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; text: string };

type KatexModule = typeof import('katex').default;

let katexModule: KatexModule | null = null;
let katexPromise: Promise<KatexModule | null> | null = null;

function loadKatex(): Promise<KatexModule | null> {
  if (katexModule) {
    return Promise.resolve(katexModule);
  }
  if (!katexPromise) {
    katexPromise = import('katex')
      .then((mod) => {
        katexModule = (mod.default ?? mod) as KatexModule;
        return katexModule;
      })
      .catch(() => {
        katexPromise = null;
        return null;
      });
  }
  return katexPromise;
}

const INLINE_MATH_REGEX = /\\\([^)]+\\\)|\$(?!\s)[^$\n]*?\S\$(?!\d)/;

function textContainsInlineMath(text: string): boolean {
  const withoutInlineCode = text.replace(/`[^`]+`/g, '');
  return INLINE_MATH_REGEX.test(withoutInlineCode);
}

function blocksContainMath(blocks: ParsedBlock[]): boolean {
  return blocks.some((block) => {
    switch (block.type) {
      case 'math':
        return true;
      case 'heading':
      case 'blockquote':
      case 'paragraph':
        return textContainsInlineMath(block.text);
      case 'list':
        return block.items.some(textContainsInlineMath);
      case 'tasklist':
        return block.items.some((item) => textContainsInlineMath(item.text));
      case 'table':
        return (
          block.headers.some(textContainsInlineMath) ||
          block.rows.some((row) => row.some(textContainsInlineMath))
        );
      default:
        return false;
    }
  });
}

function renderKatexHtml(expr: string, displayMode: boolean): string | null {
  if (!katexModule) return null;
  try {
    const raw = katexModule.renderToString(expr.trim(), {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
    });
    return sanitizeHtmlWithDomPurify(raw);
  } catch {
    return null;
  }
}

function renderInlineFormatting(
  text: string,
  katexReady: boolean
): React.ReactNode[] {
  const tokenRegex =
    /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\\\([^)]+\\\)|\$(?!\s)[^$\n]*?\S\$(?!\d)|\[[^\]]+\]\(https?:\/\/[^)]+\)|\*[^*]+\*)/g;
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
    if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
      return (
        <del key={idx} className="line-through opacity-75">
          {part.slice(2, -2)}
        </del>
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
          className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--accent-text)]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (
      (part.startsWith('\\(') && part.endsWith('\\)') && part.length > 4) ||
      (part.startsWith('$') && part.endsWith('$') && part.length > 2)
    ) {
      const expr = part.startsWith('\\(')
        ? part.slice(2, -2)
        : part.slice(1, -1);
      const html = katexReady ? renderKatexHtml(expr, false) : null;
      if (html) {
        return (
          <span
            key={idx}
            className="inline-block align-baseline text-[var(--text-primary)]"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
      return (
        <code
          key={idx}
          className="rounded border border-[var(--accent-primary)]/25 bg-[var(--accent-primary)]/5 px-1.5 py-0.5 font-mono text-[12px] text-[var(--accent-text)]"
        >
          {expr}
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
          className="font-medium text-[var(--accent-text)] underline underline-offset-2 hover:opacity-85"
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

    // Display math block ($$ ... $$ or \[ ... \])
    const trimmedLine = line.trim();
    if (trimmedLine.startsWith('$$') || trimmedLine.startsWith('\\[')) {
      const endFence = trimmedLine.startsWith('$$') ? '$$' : '\\]';
      if (trimmedLine.length > 4 && trimmedLine.endsWith(endFence)) {
        blocks.push({
          type: 'math',
          content: trimmedLine.slice(2, -2).trim(),
        });
        i += 1;
        continue;
      }
      const mathLines: string[] = [trimmedLine.slice(2)];
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith(endFence)) {
        mathLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        mathLines.push(lines[i].trim().slice(0, -2));
        i += 1;
      }
      blocks.push({
        type: 'math',
        content: mathLines.join('\n').trim(),
      });
      continue;
    }

    // Fenced code block
    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim() || 'text';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      const closed = i < lines.length;
      if (closed) i += 1;
      blocks.push({
        type: 'code',
        language: lang,
        content: codeLines.join('\n'),
        closed,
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

    if (/^[-*_]{3,}$/.test(trimmedLine)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    if (/^[-*]\s+\[[ xX]\]\s+/.test(line.trimStart())) {
      const items: Array<{ checked: boolean; text: string }> = [];
      while (
        i < lines.length &&
        /^[-*]\s+\[[ xX]\]\s+/.test(lines[i].trimStart())
      ) {
        const raw = lines[i].trimStart();
        const checked = /^[-*]\s+\[[xX]\]/.test(raw);
        items.push({
          checked,
          text: raw.replace(/^[-*]\s+\[[ xX]\]\s+/, ''),
        });
        i += 1;
      }
      blocks.push({ type: 'tasklist', items });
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
      !lines[i].trim().startsWith('$$') &&
      !lines[i].trim().startsWith('\\[') &&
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

const MarkdownBlockItem = memo(function MarkdownBlockItem({
  block,
  isBlockStreaming,
  katexReady,
  onOpenInCanvas,
}: {
  block: ParsedBlock;
  isBlockStreaming: boolean;
  katexReady: boolean;
  onOpenInCanvas?: (params: {
    title: string;
    artifactType: ArtifactType;
    language: string;
    content: string;
  }) => void;
}) {
  if (block.type === 'code') {
    // While streaming an unclosed fence, render lightweight monospace to avoid repeated Shiki/Mermaid runs per token
    if (isBlockStreaming && !block.closed) {
      return (
        <div className="my-2.5 overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
            <span>{block.language || 'code'} · streaming</span>
          </div>
          <pre className="overflow-x-auto p-3 font-mono text-[12px] leading-relaxed text-[var(--text-primary)]">
            <code>{block.content}</code>
          </pre>
        </div>
      );
    }

    if (block.language.toLowerCase() === 'mermaid') {
      return (
        <LocalErrorBoundary
          label="Mermaid diagram render failed"
          rawText={block.content}
        >
          <DynamicMermaidBlock
            content={block.content}
            onOpenInCanvas={onOpenInCanvas}
          />
        </LocalErrorBoundary>
      );
    }
    return (
      <DynamicCodeBlockCard
        language={block.language}
        content={block.content}
        onOpenInCanvas={onOpenInCanvas}
      />
    );
  }

  if (block.type === 'math') {
    const html = katexReady ? renderKatexHtml(block.content, true) : null;
    return html ? (
      <div
        className="my-2 overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-4 py-2 text-center"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    ) : (
      <pre className="my-2 overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 font-mono text-xs">
        <code>{block.content}</code>
      </pre>
    );
  }

  if (block.type === 'heading') {
    if (block.level === 1) {
      return (
        <h1 className="pt-1 text-base font-bold tracking-tight">
          {renderInlineFormatting(block.text, katexReady)}
        </h1>
      );
    }
    if (block.level === 2) {
      return (
        <h2 className="pt-1 text-sm font-semibold">
          {renderInlineFormatting(block.text, katexReady)}
        </h2>
      );
    }
    return (
      <h3 className="font-mono text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
        {renderInlineFormatting(block.text, katexReady)}
      </h3>
    );
  }

  if (block.type === 'blockquote') {
    return (
      <blockquote className="border-l-2 border-[var(--accent-primary)]/60 pl-3 text-xs italic text-[var(--text-secondary)]">
        {renderInlineFormatting(block.text, katexReady)}
      </blockquote>
    );
  }

  if (block.type === 'hr') {
    return <hr className="my-2 border-[var(--border-hairline)]" />;
  }

  if (block.type === 'tasklist') {
    return (
      <ul className="space-y-1 pl-1">
        {block.items.map((item, itemIdx) => (
          <li key={itemIdx} className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={item.checked}
              readOnly
              aria-label={item.text}
              className="mt-1 size-3.5 accent-[var(--accent-primary)]"
            />
            <span className={item.checked ? 'line-through opacity-70' : ''}>
              {renderInlineFormatting(item.text, katexReady)}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  if (block.type === 'list') {
    const Tag = block.ordered ? 'ol' : 'ul';
    return (
      <Tag
        className={cn(
          'space-y-1 pl-5',
          block.ordered ? 'list-decimal' : 'list-disc'
        )}
      >
        {block.items.map((item, itemIdx) => (
          <li key={itemIdx}>{renderInlineFormatting(item, katexReady)}</li>
        ))}
      </Tag>
    );
  }

  if (block.type === 'table') {
    return (
      <div className="my-2 overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[var(--bg-subtle)] font-semibold">
            <tr>
              {block.headers.map((header, hIdx) => (
                <th
                  key={hIdx}
                  className="border-b border-[var(--border-hairline)] px-3 py-2"
                >
                  {renderInlineFormatting(header, katexReady)}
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
                    {renderInlineFormatting(cell, katexReady)}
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
    <p className="whitespace-pre-wrap">
      {renderInlineFormatting(block.text, katexReady)}
    </p>
  );
});

function MarkdownRendererImpl({
  content,
  isStreaming = false,
  onOpenInCanvas,
}: {
  content: string;
  isStreaming?: boolean;
  onOpenInCanvas?: (params: {
    title: string;
    artifactType: ArtifactType;
    language: string;
    content: string;
  }) => void;
}) {
  const blocks = parseMarkdownBlocks(content);
  const needsKatex = blocksContainMath(blocks);
  const [katexLoaded, setKatexLoaded] = useState<boolean>(
    () => katexModule !== null
  );
  const isKatexReady = katexLoaded || katexModule !== null;

  useEffect(() => {
    if (!needsKatex || katexModule) {
      return;
    }
    let cancelled = false;
    void loadKatex().then((mod) => {
      if (!cancelled && mod) {
        setKatexLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [needsKatex]);

  return (
    <div className="space-y-3 text-sm leading-relaxed text-[var(--text-primary)]">
      {blocks.map((block, idx) => (
        <MarkdownBlockItem
          key={idx}
          block={block}
          isBlockStreaming={isStreaming && idx === blocks.length - 1}
          katexReady={isKatexReady}
          onOpenInCanvas={onOpenInCanvas}
        />
      ))}
    </div>
  );
}

export const MarkdownRenderer = memo(MarkdownRendererImpl);
