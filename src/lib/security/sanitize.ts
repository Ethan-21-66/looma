export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Strips dangerous inline event handlers, script/object/embed tags, and javascript: URLs
 * before rendering untrusted Markdown/HTML snippets.
 */
export function sanitizeHtmlFragment(html: string): string {
  return html
    .replace(/<\s*(script|iframe|object|embed|form)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|link|meta)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"');
}

/**
 * Wraps user/LLM HTML or React-like snippet into a locked-down iframe srcDoc
 * executed inside `sandbox="allow-scripts"` (no allow-same-origin, no top navigation).
 */
export function buildSandboxedSrcDoc(rawHtml: string): string {
  const isFullDoc = /<!doctype|<html/i.test(rawHtml);
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https: blob:;" />`;

  if (isFullDoc) {
    if (/<head[^>]*>/i.test(rawHtml)) {
      return rawHtml.replace(/<head([^>]*)>/i, `<head$1>${cspMeta}`);
    }
    return `${cspMeta}\n${rawHtml}`;
  }

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    ${cspMeta}
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        padding: 16px;
        font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
        color: #0f172a;
        background: #ffffff;
        line-height: 1.5;
      }
    </style>
  </head>
  <body>
    ${rawHtml}
  </body>
</html>`;
}

/**
 * Safe lightweight Markdown-to-HTML converter for Living Canvas preview.
 * Escapes raw HTML first so untrusted LLM output cannot inject scripts.
 */
export function renderSafeMarkdownHtml(markdown: string): string {
  const escaped = escapeHtml(markdown);
  const lines = escaped.split('\n');
  const out: string[] = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.startsWith('```')) {
      if (inCodeBlock) {
        out.push('</code></pre>');
        inCodeBlock = false;
      } else {
        out.push(
          '<pre class="rounded-lg border border-border bg-muted/60 p-3 font-mono text-xs overflow-x-auto my-2"><code>'
        );
        inCodeBlock = true;
      }
      continue;
    }

    if (inCodeBlock) {
      out.push(`${line}\n`);
      continue;
    }

    if (line.startsWith('### ')) {
      out.push(`<h3 class="mt-4 mb-1.5 text-sm font-semibold">${formatInline(line.slice(4))}</h3>`);
    } else if (line.startsWith('## ')) {
      out.push(`<h2 class="mt-4 mb-2 text-base font-semibold">${formatInline(line.slice(3))}</h2>`);
    } else if (line.startsWith('# ')) {
      out.push(`<h1 class="mt-2 mb-2 text-lg font-bold">${formatInline(line.slice(2))}</h1>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      out.push(`<li class="ml-4 list-disc text-sm leading-relaxed">${formatInline(line.slice(2))}</li>`);
    } else if (line.trim() === '') {
      out.push('<div class="h-2"></div>');
    } else {
      out.push(`<p class="text-sm leading-relaxed">${formatInline(line)}</p>`);
    }
  }

  if (inCodeBlock) {
    out.push('</code></pre>');
  }

  return out.join('');
}

function formatInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(
      /`([^`]+)`/g,
      '<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">$1</code>'
    );
}
