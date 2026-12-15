import DOMPurify from 'dompurify';
import { buildZipBlob } from '@/lib/ai/zip';
import { escapeHtml } from '@/lib/security/sanitize';

const ALLOWED_CSS_PROPERTIES = new Set([
  'text-align',
  'font-size',
  'font-weight',
  'font-family',
  'line-height',
  'text-indent',
  'margin-left',
  'page-break-before',
]);

const IMG_ONLY_CSS_PROPERTIES = new Set(['width', 'max-width', 'height']);

const SAFE_CSS_VALUE_RE =
  /^[a-zA-Z0-9\s.,'"%+\-/#]+$/;

export function sanitizeStyleAttribute(
  rawStyle: string,
  tagName = 'div'
): string {
  const lowerTag = tagName.toLowerCase();
  const safeParts: string[] = [];

  for (const decl of rawStyle.split(';')) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;

    const isAllowed =
      ALLOWED_CSS_PROPERTIES.has(prop) ||
      (lowerTag === 'img' && IMG_ONLY_CSS_PROPERTIES.has(prop));
    if (!isAllowed) continue;

    // Block url(), expression(), javascript:, etc.
    if (/url\s*\(|expression\s*\(|javascript:|import|@/i.test(val)) continue;
    if (!SAFE_CSS_VALUE_RE.test(val)) continue;

    safeParts.push(`${prop}: ${val}`);
  }

  return safeParts.join('; ');
}

function formatInlineMarkdownToHtml(text: string): string {
  // Preserve inline HTML tags while converting markdown emphasis/code outside tags
  const segments = text.split(/(<[^>]+>)/g);
  return segments
    .map((seg) => {
      if (seg.startsWith('<') && seg.endsWith('>')) {
        return seg;
      }
      return seg
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');
    })
    .join('');
}

function isTableSeparatorLine(line: string): boolean {
  return /^\|?[\s:-]+\|[\s|:-]+$/.test(line.trim());
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isResolvableImageSrc(src: string): boolean {
  const trimmed = src.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
}

function replaceUnresolvableImages(html: string): string {
  return html.replace(/<img\b([^>]*?)\/?\s*>/gi, (fullMatch, attrs: string) => {
    const srcMatch = /\bsrc\s*=\s*["']([^"']*)["']/i.exec(attrs);
    const altMatch = /\balt\s*=\s*["']([^"']*)["']/i.exec(attrs);
    const src = srcMatch?.[1] ?? '';
    const alt = altMatch?.[1]?.trim() || src.trim() || 'Image placeholder';

    if (!src || !isResolvableImageSrc(src)) {
      return `<span class="looma-img-placeholder" role="img" aria-label="${escapeHtml(alt)}">${escapeHtml(alt)}</span>`;
    }
    return fullMatch;
  });
}

function replacePageBreakDivs(html: string): string {
  return html.replace(
    /<div\b([^>]*page-break-before\s*:\s*always[^>]*)>\s*<\/div>/gi,
    '<div class="looma-page-break" style="page-break-before: always;" data-page-break="true"><span>Page Break</span></div>'
  );
}

let purifyConfigured = false;
function sanitizeHtmlWithAllowlist(html: string): string {
  if (typeof window === 'undefined' || !DOMPurify?.sanitize) {
    return html;
  }
  if (!purifyConfigured && typeof DOMPurify.addHook === 'function') {
    DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
      if (data.attrName === 'style') {
        const cleaned = sanitizeStyleAttribute(data.attrValue, node.tagName);
        if (cleaned) {
          data.attrValue = cleaned;
        } else {
          data.keepAttr = false;
        }
      }
    });
    purifyConfigured = true;
  }

  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'div',
      'span',
      'strong',
      'b',
      'em',
      'i',
      'u',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ul',
      'ol',
      'li',
      'blockquote',
      'pre',
      'code',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'img',
      'a',
      'sup',
      'sub',
    ],
    ALLOWED_ATTR: [
      'style',
      'class',
      'src',
      'alt',
      'width',
      'height',
      'href',
      'target',
      'rel',
      'role',
      'aria-label',
      'data-page-break',
    ],
    ALLOW_DATA_ATTR: false,
  });
}

/**
 * Converts Markdown (including safe inline/block HTML such as APA cover pages,
 * centered paragraphs, <br/>, page breaks, and <img> tags) into sanitized HTML.
 * - Strips <!-- ... --> HTML comments
 * - Converts **bold** / *italic* inside HTML <p> tags
 * - Replaces unresolved local <img src="LOGO.png"> with a neutral placeholder
 * - Sanitizes style attributes to a strict typography/layout allowlist
 */
export function renderSafeCanvasMarkdownHtml(rawMarkdown: string): string {
  // 1. Strip HTML comments completely (prevents <!-- COVER PAGE --> and --> arrows)
  const withoutComments = rawMarkdown.replace(/<!--[\s\S]*?-->/g, '');
  const lines = withoutComments.split('\n');
  const htmlBlocks: string[] = [];

  let inCode = false;
  let codeLines: string[] = [];
  let inList = false;
  let htmlBuffer: string[] = [];
  let openHtmlTag: string | null = null;

  const flushList = () => {
    if (inList) {
      htmlBlocks.push('</ul>');
      inList = false;
    }
  };

  const flushHtmlBuffer = () => {
    if (htmlBuffer.length > 0) {
      const joined = htmlBuffer.join('\n');
      htmlBlocks.push(formatInlineMarkdownToHtml(joined));
      htmlBuffer = [];
      openHtmlTag = null;
    }
  };

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      flushList();
      flushHtmlBuffer();
      if (inCode) {
        htmlBlocks.push(
          `<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`
        );
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    // Collect multi-line HTML blocks (<p ...> ... </p>, <div ...>...</div>, <table>...</table>)
    if (openHtmlTag) {
      htmlBuffer.push(line);
      if (new RegExp(`</${openHtmlTag}\\s*>`, 'i').test(trimmed)) {
        flushHtmlBuffer();
      }
      continue;
    }

    const htmlBlockOpenMatch =
      /^<(p|div|table|blockquote|section|header|footer|center)\b[^>]*>/i.exec(
        trimmed
      );
    if (htmlBlockOpenMatch) {
      flushList();
      const tag = htmlBlockOpenMatch[1].toLowerCase();
      if (new RegExp(`</${tag}\\s*>`, 'i').test(trimmed)) {
        htmlBlocks.push(formatInlineMarkdownToHtml(line));
      } else {
        openHtmlTag = tag;
        htmlBuffer.push(line);
      }
      continue;
    }

    // Standalone void HTML elements (<br/>, <hr/>, <img .../>)
    if (/^<(br|hr|img)\b[^>]*\/?>$/i.test(trimmed)) {
      flushList();
      htmlBlocks.push(trimmed);
      continue;
    }

    // Markdown table
    if (
      line.includes('|') &&
      idx + 1 < lines.length &&
      isTableSeparatorLine(lines[idx + 1])
    ) {
      flushList();
      const headers = parseTableRow(line);
      const rows: string[][] = [];
      let rowIdx = idx + 2;
      while (
        rowIdx < lines.length &&
        lines[rowIdx].trim().includes('|') &&
        !lines[rowIdx].trim().startsWith('```')
      ) {
        rows.push(parseTableRow(lines[rowIdx]));
        rowIdx += 1;
      }
      const thead = `<thead><tr>${headers
        .map((h) => `<th>${formatInlineMarkdownToHtml(h)}</th>`)
        .join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map(
          (r) =>
            `<tr>${r
              .map((c) => `<td>${formatInlineMarkdownToHtml(c)}</td>`)
              .join('')}</tr>`
        )
        .join('')}</tbody>`;
      htmlBlocks.push(`<div class="looma-table-wrap"><table>${thead}${tbody}</table></div>`);
      idx = rowIdx - 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flushList();
      htmlBlocks.push('<hr />');
    } else if (trimmed.startsWith('### ')) {
      flushList();
      htmlBlocks.push(`<h3>${formatInlineMarkdownToHtml(trimmed.slice(4))}</h3>`);
    } else if (trimmed.startsWith('## ')) {
      flushList();
      htmlBlocks.push(`<h2>${formatInlineMarkdownToHtml(trimmed.slice(3))}</h2>`);
    } else if (trimmed.startsWith('# ')) {
      flushList();
      htmlBlocks.push(`<h1>${formatInlineMarkdownToHtml(trimmed.slice(2))}</h1>`);
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      if (!inList) {
        htmlBlocks.push('<ul>');
        inList = true;
      }
      htmlBlocks.push(`<li>${formatInlineMarkdownToHtml(trimmed.slice(2))}</li>`);
    } else if (trimmed === '') {
      flushList();
    } else {
      flushList();
      htmlBlocks.push(`<p>${formatInlineMarkdownToHtml(line)}</p>`);
    }
  }

  flushList();
  flushHtmlBuffer();
  if (inCode && codeLines.length > 0) {
    htmlBlocks.push(
      `<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`
    );
  }

  const combined = replacePageBreakDivs(
    replaceUnresolvableImages(htmlBlocks.join('\n'))
  );
  return sanitizeHtmlWithAllowlist(combined);
}

export function buildApaPrintHtml(
  title: string,
  rawContent: string,
  artifactType: string
): string {
  const bodyHtml =
    artifactType === 'markdown'
      ? renderSafeCanvasMarkdownHtml(rawContent)
      : `<pre style="white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:11pt;line-height:1.45;">${escapeHtml(rawContent)}</pre>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: letter; margin: 1in; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Times New Roman', Times, serif;
      font-size: 12pt;
      line-height: 2;
      color: #111111;
      margin: 0;
      padding: 0;
      font-variant-ligatures: none;
      font-feature-settings: "liga" 0, "calt" 0;
    }
    h1, h2, h3 { font-family: 'Times New Roman', Times, serif; color: #111111; margin: 0.75em 0 0.35em; line-height: 1.4; }
    h1 { font-size: 14pt; font-weight: 700; text-align: center; }
    h2 { font-size: 12pt; font-weight: 700; }
    h3 { font-size: 12pt; font-weight: 700; font-style: italic; }
    p { margin: 0 0 0.6em; }
    ul, ol { margin: 0.4em 0 0.8em 1.25em; padding: 0; }
    table { width: 100%; border-collapse: collapse; margin: 1em 0; font-size: 10.5pt; line-height: 1.4; }
    th, td { border-top: 1px solid #222; border-bottom: 1px solid #222; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { font-weight: 700; }
    pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-ligatures: none; font-feature-settings: "liga" 0, "calt" 0; }
    .looma-img-placeholder {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 110px;
      height: 56px;
      padding: 6px 12px;
      margin: 4px;
      border: 1px dashed #666;
      border-radius: 4px;
      font-family: system-ui, sans-serif;
      font-size: 9pt;
      color: #555;
      background: #f5f5f5;
    }
    .looma-page-break {
      page-break-before: always;
      break-before: page;
      height: 0;
      margin: 0;
      padding: 0;
      overflow: hidden;
    }
    .looma-page-break span { display: none; }
    @media screen {
      body { max-width: 8.5in; margin: 24px auto; padding: 0.75in 1in; background: #fff; box-shadow: 0 2px 16px rgba(0,0,0,0.08); }
    }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildDocxParagraphXml(
  text: string,
  options?: {
    bold?: boolean;
    align?: 'left' | 'center' | 'right';
    sizeHalfPt?: number;
    pageBreakBefore?: boolean;
  }
): string {
  const alignXml =
    options?.align && options.align !== 'left'
      ? `<w:jc w:val="${options.align}"/>`
      : '';
  const pbXml = options?.pageBreakBefore ? '<w:pageBreakBefore/>' : '';
  const pPr = `<w:pPr><w:spacing w:line="480" w:lineRule="auto" w:after="120"/>${alignXml}${pbXml}</w:pPr>`;
  const size = options?.sizeHalfPt ?? 24; // 12pt = 24 half-points

  // Parse inline **bold** segments
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  const runs = (parts.length > 0 ? parts : [''])
    .map((part) => {
      const isBold =
        options?.bold || (part.startsWith('**') && part.endsWith('**'));
      const clean =
        part.startsWith('**') && part.endsWith('**')
          ? part.slice(2, -2)
          : part;
      const rPr = `<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>${isBold ? '<w:b/>' : ''}<w:sz w:val="${size}"/></w:rPr>`;
      return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(clean)}</w:t></w:r>`;
    })
    .join('');

  return `<w:p>${pPr}${runs}</w:p>`;
}

/**
 * Generates a standards-compliant minimal OOXML .docx Blob (Times New Roman 12pt,
 * double-spaced, 1-inch margins) using the existing ZIP builder so Word / Pages /
 * Google Docs open the exported Canvas document directly.
 */
export function buildDocxBlob(title: string, rawContent: string): Blob {
  const stripped = rawContent
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<strong>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b>([\s\S]*?)<\/b>/gi, '**$1**')
    .replace(/<div[^>]*page-break-before\s*:\s*always[^>]*>\s*<\/div>/gi, '\n[[PAGE_BREAK]]\n')
    .replace(/<img\b[^>]*alt=["']([^"']+)["'][^>]*>/gi, '[Image: $1]')
    .replace(/<[^>]+>/g, '');

  const lines = stripped.split('\n');
  const paragraphs: string[] = [];
  let pendingPageBreak = false;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (trimmed === '[[PAGE_BREAK]]') {
      pendingPageBreak = true;
      continue;
    }

    if (trimmed.startsWith('# ')) {
      paragraphs.push(
        buildDocxParagraphXml(trimmed.slice(2), {
          bold: true,
          align: 'center',
          sizeHalfPt: 28,
          pageBreakBefore: pendingPageBreak,
        })
      );
    } else if (trimmed.startsWith('## ')) {
      paragraphs.push(
        buildDocxParagraphXml(trimmed.slice(3), {
          bold: true,
          sizeHalfPt: 26,
          pageBreakBefore: pendingPageBreak,
        })
      );
    } else if (trimmed.startsWith('### ')) {
      paragraphs.push(
        buildDocxParagraphXml(trimmed.slice(4), {
          bold: true,
          sizeHalfPt: 24,
          pageBreakBefore: pendingPageBreak,
        })
      );
    } else {
      paragraphs.push(
        buildDocxParagraphXml(trimmed, {
          pageBreakBefore: pendingPageBreak,
        })
      );
    }
    pendingPageBreak = false;
  }

  if (paragraphs.length === 0) {
    paragraphs.push(buildDocxParagraphXml(title || 'Document'));
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphs.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="12240" w:h="15840"/>
      <w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const zipBlob = buildZipBlob([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'word/document.xml', content: documentXml },
  ]);
  return new Blob([zipBlob], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
