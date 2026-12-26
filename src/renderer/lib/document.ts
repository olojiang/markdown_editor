import { buildHeadingTree, highlightSyntax, renderMarkdown, renderMarkdownDocument, type HeadingNode } from '@/renderer/lib/markdown';

export type DocumentKind = 'html' | 'json' | 'markdown' | 'text';

const htmlExtensions = new Set(['htm', 'html']);
const jsonExtensions = new Set(['json']);
const markdownExtensions = new Set(['markdown', 'md', 'mdown']);
const textExtensions = new Set(['text', 'txt']);

export const supportedDocumentExtensions = [
  'md',
  'markdown',
  'mdown',
  'html',
  'htm',
  'txt',
  'text',
  'json',
] as const;

export function extensionFromFileName(fileName: string | null | undefined): string {
  const name = fileName ?? '';
  const dotIndex = name.lastIndexOf('.');
  return dotIndex >= 0 ? name.slice(dotIndex + 1).toLowerCase() : '';
}

export function documentKindFromFileName(fileName: string | null | undefined): DocumentKind {
  const extension = extensionFromFileName(fileName);
  if (htmlExtensions.has(extension)) {
    return 'html';
  }
  if (jsonExtensions.has(extension)) {
    return 'json';
  }
  if (textExtensions.has(extension)) {
    return 'text';
  }
  return 'markdown';
}

export function documentLabel(kind: DocumentKind): string {
  if (kind === 'html') {
    return 'HTML';
  }
  if (kind === 'json') {
    return 'JSON';
  }
  if (kind === 'text') {
    return 'Text';
  }
  return 'Markdown';
}

export function isPreviewableDocumentKind(kind: DocumentKind): boolean {
  return kind === 'markdown' || kind === 'html';
}

export function monacoLanguageForDocument(kind: DocumentKind): string {
  if (kind === 'html') {
    return 'html';
  }
  if (kind === 'json') {
    return 'json';
  }
  if (kind === 'text') {
    return 'plaintext';
  }
  return 'markdown';
}

export function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}


import { nestHeadingNodes } from '@/renderer/lib/heading-tree';
import { htmlToMarkdown, isUnsafeUrl } from '@/renderer/lib/html-to-markdown';
import { buildTextHeadingTree } from '@/renderer/lib/text-headings';

export { htmlToMarkdown };

function headingLineNumber(lines: string[], level: number, text: string, index: number): number {
  const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingPattern = new RegExp(`<h${level}\\b[^>]*>.*${escapedText}.*<\\/h${level}>`, 'i');
  const lineIndex = lines.findIndex((line) => headingPattern.test(line));
  return lineIndex >= 0 ? lineIndex + 1 : index + 1;
}

export interface RenderedDocumentPreview {
  html: string;
  headings: HeadingNode[];
  mermaidCount: number;
}

function processHtmlPreview(source: string): RenderedDocumentPreview {
  const document = new DOMParser().parseFromString(source, 'text/html');
  document.querySelectorAll('script, iframe, object, embed, style').forEach((node) => node.remove());
  const lines = source.split('\n');
  const headings: HeadingNode[] = [];
  document.body.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6').forEach((heading, index) => {
    const text = heading.textContent?.trim() || `Heading ${index + 1}`;
    const level = Number(heading.tagName.slice(1));
    const sourceLine = headingLineNumber(lines, level, heading.textContent?.trim() ?? '', index);
    if (!heading.id) {
      heading.id = `html-heading-${index + 1}`;
    }
    heading.dataset.sourceLine = String(sourceLine);
    headings.push({
      id: heading.id,
      level,
      title: text,
      collapsed: false,
      children: [],
      sourceLine,
    } as HeadingNode & { sourceLine: number });
  });
  document.querySelectorAll<HTMLElement>('*').forEach((node) => {
    Array.from(node.attributes).forEach((attribute) => {
      const name = attribute.name.toLowerCase();
      if (name.startsWith('on') || name === 'srcdoc') {
        node.removeAttribute(attribute.name);
        return;
      }
      if ((name === 'href' || name === 'src') && isUnsafeUrl(attribute.value)) {
        node.removeAttribute(attribute.name);
      }
    });
  });

  return {
    html: document.body.innerHTML,
    headings: nestHeadingNodes(headings),
    mermaidCount: 0,
  };
}

export function sanitizeHtmlPreview(source: string): string {
  if (typeof DOMParser === 'undefined') {
    return source.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  }
  return processHtmlPreview(source).html;
}

export function renderDocumentPreviewWithHeadings(source: string, kind: DocumentKind): RenderedDocumentPreview {
  if (kind === 'markdown') {
    const rendered = renderMarkdownDocument(source);
    return { html: rendered.html, headings: rendered.headings, mermaidCount: rendered.mermaidCount };
  }
  if (kind === 'html') {
    return typeof DOMParser === 'undefined'
      ? { html: sanitizeHtmlPreview(source), headings: [], mermaidCount: 0 }
      : processHtmlPreview(source);
  }
  if (kind === 'text') {
    return {
      html: `<pre class="plain-text-preview language-text"><code>${escapeHtmlText(source)}</code></pre>`,
      headings: buildTextHeadingTree(source),
      mermaidCount: 0,
    };
  }

  return {
    html: `<pre class="plain-text-preview language-json"><code class="language-json">${highlightSyntax(source, 'json')}</code></pre>`,
    headings: [],
    mermaidCount: 0,
  };
}

export function renderDocumentPreview(source: string, kind: DocumentKind): string {
  if (kind === 'markdown') {
    return renderMarkdown(source);
  }
  if (kind === 'html') {
    return sanitizeHtmlPreview(source);
  }

  if (kind === 'json') {
    return `<pre class="plain-text-preview language-json"><code class="language-json">${highlightSyntax(source, 'json')}</code></pre>`;
  }

  return `<pre class="plain-text-preview language-text"><code>${escapeHtmlText(source)}</code></pre>`;
}


export { buildTextHeadingTree };
export function buildDocumentHeadingTree(source: string, kind: DocumentKind): HeadingNode[] {
  if (kind === 'markdown') {
    return buildHeadingTree(source);
  }
  if (kind === 'text') {
    return buildTextHeadingTree(source);
  }
  if (kind !== 'html' || typeof DOMParser === 'undefined') {
    return [];
  }
  return processHtmlPreview(source).headings;
}

export function formatJsonDocument(source: string, compact = false): string {
  return JSON.stringify(JSON.parse(source), null, compact ? 0 : 2);
}
