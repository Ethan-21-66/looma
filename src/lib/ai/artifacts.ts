import type { ArtifactType } from '@/types/database';

export interface ExtractedArtifact {
  title: string;
  artifactType: ArtifactType;
  language: string | null;
  content: string;
}

const FENCE_REGEX = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;

export function extractArtifactFromContent(
  text: string,
  options?: { forceMarkdownIfCanvasCommand?: boolean }
): ExtractedArtifact | null {
  const matches = Array.from(text.matchAll(FENCE_REGEX));

  if (matches.length > 0) {
    // Prefer the largest or most structured code fence
    const best = matches.reduce((acc, curr) =>
      curr[2].length > acc[2].length ? curr : acc
    );
    const rawLang = (best[1] ?? '').toLowerCase().trim();
    const content = (best[2] ?? '').trim();

    if (content.length < 16) return null;

    if (rawLang === 'mermaid') {
      return {
        title: 'System Diagram',
        artifactType: 'diagram',
        language: 'mermaid',
        content,
      };
    }

    if (rawLang === 'html' || rawLang === 'htm') {
      return {
        title: 'Interactive HTML Preview',
        artifactType: 'html',
        language: 'html',
        content,
      };
    }

    if (rawLang === 'markdown' || rawLang === 'md') {
      return {
        title: 'Markdown Document',
        artifactType: 'markdown',
        language: 'markdown',
        content,
      };
    }

    const langLabel = rawLang ? rawLang.toUpperCase() : 'Code';
    return {
      title: `${langLabel} Artifact`,
      artifactType: 'code',
      language: rawLang || 'text',
      content,
    };
  }

  // If user explicitly invoked /canvas or response is a structured multi-heading Markdown doc
  const hasStructuredMarkdown =
    /^#{1,2}\s+.+/m.test(text) && text.trim().length > 180;

  if (
    options?.forceMarkdownIfCanvasCommand ||
    (hasStructuredMarkdown && !text.includes('_(local dev stream'))
  ) {
    return {
      title: 'Canvas Document',
      artifactType: 'markdown',
      language: 'markdown',
      content: text.trim(),
    };
  }

  return null;
}

export function getDownloadExtension(
  artifactType: ArtifactType,
  language: string | null
): string {
  if (artifactType === 'markdown') return 'md';
  if (artifactType === 'html') return 'html';
  if (artifactType === 'diagram') return 'mmd';
  if (artifactType === 'image') return 'png';
  if (artifactType === 'video') return 'mp4';

  const lang = (language ?? '').toLowerCase();
  if (lang === 'typescript' || lang === 'ts') return 'ts';
  if (lang === 'tsx') return 'tsx';
  if (lang === 'javascript' || lang === 'js') return 'js';
  if (lang === 'jsx') return 'jsx';
  if (lang === 'python' || lang === 'py') return 'py';
  if (lang === 'sql') return 'sql';
  if (lang === 'json') return 'json';
  return 'txt';
}
