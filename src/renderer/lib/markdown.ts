import { highlightSyntax } from '@/renderer/lib/syntax-highlight';

export { highlightSyntax };
import MarkdownIt from 'markdown-it';
import { escapeHtml } from 'markdown-it/lib/common/utils.mjs';
import type Token from 'markdown-it/lib/token.mjs';

export interface HeadingNode {
  id: string;
  level: number;
  sourceLine?: number;
  title: string;
  collapsed: boolean;
  children: HeadingNode[];
}

function slugify(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return slug || 'section';
}

function createSlugger(): (value: string) => string {
  const seen = new Map<string, number>();

  return (value: string) => {
    const base = slugify(value);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

function plainText(tokens: Token[], index: number): string {
  const inline = tokens[index + 1];
  return inline?.children?.map((child) => child.content).join('') ?? inline?.content ?? '';
}

function renderCodeCopyButton(): string {
  return [
    '<button class="markdown-code-copy icon-button" type="button" data-code-action="copy" aria-label="复制代码" title="复制代码">',
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 8h10v12H8z M6 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>',
    '</button>',
  ].join('');
}

function normalizeSequenceMessage(message: string): string {
  return message
    .replace(/=>/g, '⇒')
    .replace(/,/g, '，')
    .replace(/\.\.\./g, '…')
    .replace(/[{};]/g, ' ');
}

function quoteMermaidText(value: string): string {
  const trimmed = value.trim();
  if (/^["'].*["']$/.test(trimmed)) {
    return trimmed;
  }
  return `"${trimmed.replace(/"/g, '#quot;')}"`;
}

function shouldQuoteFlowchartLabel(value: string): boolean {
  const trimmed = value.trim();
  return Boolean(trimmed) && !/^["'`]/.test(trimmed) && /[^\w\s-]/u.test(trimmed);
}

function normalizeFlowchartSource(source: string): string {
  if (!/^\s*(?:flowchart|graph)\b/m.test(source)) {
    return source;
  }

  return source.replace(
    /(\b[A-Za-z][\w-]*\s*)([\[{])([^\[\]\{\}\n]*[^\w\s-][^\[\]\{\}\n]*)([\]}])/gu,
    (match, id: string, open: string, label: string, close: string) => {
      return shouldQuoteFlowchartLabel(label) ? `${id}${open}${quoteMermaidText(label)}${close}` : match;
    },
  );
}

function normalizeQuadrantChartSource(source: string): string {
  if (!/^\s*quadrantChart\b/m.test(source)) {
    return source;
  }

  return source.split('\n').map((line) => {
    const indent = line.match(/^\s*/)?.[0] ?? '';
    const trimmed = line.trim();
    const axis = trimmed.match(/^(x-axis|y-axis)\s+(.+?)\s+-->\s+(.+)$/);
    if (axis) {
      return `${indent}${axis[1]} ${quoteMermaidText(axis[2])} --> ${quoteMermaidText(axis[3])}`;
    }

    const quadrant = trimmed.match(/^(quadrant-[1-4])\s+(.+)$/);
    if (quadrant) {
      return `${indent}${quadrant[1]} ${quoteMermaidText(quadrant[2])}`;
    }

    const point = trimmed.match(/^(.+?):\s*(\[[\d.\s,-]+\])$/);
    if (point && !/^["'].*["']$/.test(point[1].trim())) {
      return `${indent}${quoteMermaidText(point[1])}: ${point[2]}`;
    }

    return line;
  }).join('\n');
}

export function normalizeMermaidSource(source: string): string {
  const sequenceNormalized = !/^\s*sequenceDiagram\b/m.test(source)
    ? source
    : source.split('\n').map((line) => {
      const message = line.match(/^(\s*\w+\s*(?:--|-)>>[+-]?\s*\w+\s*:)(.*)$/);
      return message ? `${message[1]}${normalizeSequenceMessage(message[2])}` : line;
    }).join('\n');

  return normalizeQuadrantChartSource(normalizeFlowchartSource(sequenceNormalized));
}

function isEscaped(value: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && value[cursor] === '\\'; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function normalizeStrongEmphasisLine(line: string, boundaryMarker: string): string {
  const markers: Array<{ end: number; start: number; value: string }> = [];
  let codeSpanLength = 0;

  for (let index = 0; index < line.length;) {
    if (line[index] === '`' && !isEscaped(line, index)) {
      let end = index + 1;
      while (line[end] === '`') {
        end += 1;
      }
      const delimiterLength = end - index;
      codeSpanLength = codeSpanLength === delimiterLength ? 0 : codeSpanLength || delimiterLength;
      index = end;
      continue;
    }

    if (codeSpanLength === 0 && !isEscaped(line, index)) {
      const marker = line.slice(index, index + 2);
      if (marker === '**' || marker === '__') {
        markers.push({ end: index + 2, start: index, value: marker });
        index += 2;
        continue;
      }
    }
    index += 1;
  }

  const removals: Array<{ end: number; start: number }> = [];
  const insertions: number[] = [];
  const openMarkers = new Map<string, number>();
  markers.forEach((marker) => {
    const openIndex = openMarkers.get(marker.value);
    if (openIndex === undefined) {
      openMarkers.set(marker.value, marker.end);
      return;
    }

    const content = line.slice(openIndex, marker.start);
    if (content.trim()) {
      const leadingWhitespace = content.match(/^\s+/)?.[0].length ?? 0;
      const trailingWhitespace = content.match(/\s+$/)?.[0].length ?? 0;
      if (leadingWhitespace > 0) {
        removals.push({ start: openIndex, end: openIndex + leadingWhitespace });
      }
      if (trailingWhitespace > 0) {
        removals.push({ start: marker.start - trailingWhitespace, end: marker.start });
      }

      const trailingCharacter = Array.from(content.trimEnd()).at(-1);
      const followingCharacter = Array.from(line.slice(marker.end))[0];
      if (
        trailingCharacter && /[\p{P}\p{S}]/u.test(trailingCharacter)
        && followingCharacter && !/\s/u.test(followingCharacter)
        && !/[\p{P}\p{S}]/u.test(followingCharacter)
      ) {
        insertions.push(marker.start);
      }
    }
    openMarkers.delete(marker.value);
  });

  const edits = [
    ...removals.map((removal) => ({ ...removal, value: '' })),
    ...insertions.map((start) => ({ end: start, start, value: boundaryMarker })),
  ].sort((left, right) => right.start - left.start);

  return edits.reduce((normalized, edit) => (
    `${normalized.slice(0, edit.start)}${edit.value}${normalized.slice(edit.end)}`
  ), line);
}

function normalizeStrongEmphasisSpacing(markdown: string, boundaryMarker: string): string {
  let fence: { marker: string; length: number } | null = null;

  return markdown.split('\n').map((line) => {
    const fenceMarker = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fenceMarker) {
      if (!fence) {
        fence = { marker: fenceMarker[0], length: fenceMarker.length };
      } else if (fenceMarker[0] === fence.marker && fenceMarker.length >= fence.length) {
        fence = null;
      }
      return line;
    }

    return fence ? line : normalizeStrongEmphasisLine(line, boundaryMarker);
  }).join('\n');
}

function createStrongBoundaryMarker(markdown: string): string {
  let marker = '\uE000';
  while (markdown.includes(marker)) {
    marker += '\uE000';
  }
  return marker;
}

function renderCopyableCodeBlock(content: string, language: string, sourceLine: string | null | undefined): string {
  const sourceLineAttr = sourceLine ? ` data-source-line="${escapeHtml(sourceLine)}"` : '';
  const classAttr = language ? ` class="language-${escapeHtml(language)}"` : '';

  return [
    `<div class="markdown-code-frame"${sourceLineAttr}>`,
    renderCodeCopyButton(),
    `<pre><code${classAttr}>${highlightSyntax(content, language)}</code></pre>`,
    '</div>',
  ].join('');
}

interface HeadingTreeState {
  roots: HeadingNode[];
  stack: HeadingNode[];
  slug: (value: string) => string;
}

interface MarkdownRenderEnv extends HeadingTreeState {
  strongBoundaryMarker: string;
  mermaidCount: number;
}

function pushHeadingNode(state: HeadingTreeState, level: number, title: string): void {
  const node: HeadingNode = {
    id: state.slug(title),
    level,
    title,
    collapsed: false,
    children: [],
  };

  while (state.stack.length > 0 && state.stack[state.stack.length - 1].level >= level) {
    state.stack.pop();
  }

  const parent = state.stack[state.stack.length - 1];
  if (parent) {
    parent.children.push(node);
  } else {
    state.roots.push(node);
  }
  state.stack.push(node);
}

const markdownParser = new MarkdownIt({ breaks: true, html: false, linkify: true, typographer: true });
const sourceLineTokenTypes = new Set([
  'blockquote_open',
  'bullet_list_open',
  'code_block',
  'fence',
  'heading_open',
  'hr',
  'ordered_list_open',
  'paragraph_open',
  'table_open',
]);

function tagSourceLine(token: Token): void {
  const line = token.map?.[0];
  if (typeof line === 'number') {
    token.attrSet('data-source-line', String(line + 1));
  }
}

function renderSourceLineBreak(token: Token): string {
  const sourceLine = token.attrGet('data-source-line');
  return sourceLine ? `<br data-source-line="${escapeHtml(sourceLine)}">` : '<br>';
}

function configureMarkdownParser(md: MarkdownIt): void {
  md.renderer.rules.heading_open = (tokens, index, options, env, self) => {
    const renderEnv = env as MarkdownRenderEnv;
    const level = Number(tokens[index].tag.slice(1));
    const title = plainText(tokens, index);
    const id = renderEnv.slug(title);
    if (renderEnv.roots) {
      const node: HeadingNode = {
        id,
        level,
        title,
        collapsed: false,
        children: [],
      };
      while (renderEnv.stack.length > 0 && renderEnv.stack[renderEnv.stack.length - 1].level >= level) {
        renderEnv.stack.pop();
      }
      const parent = renderEnv.stack[renderEnv.stack.length - 1];
      if (parent) {
        parent.children.push(node);
      } else {
        renderEnv.roots.push(node);
      }
      renderEnv.stack.push(node);
    }
    tokens[index].attrSet('id', id);
    tagSourceLine(tokens[index]);
    return self.renderToken(tokens, index, options);
  };

  md.renderer.rules.link_open = (tokens, index, options, env, self) => {
    const href = tokens[index].attrGet('href')?.trim() ?? '';
    if (href && !href.startsWith('#')) {
      tokens[index].attrSet('target', '_blank');
      tokens[index].attrSet('rel', 'noopener noreferrer');
    }
    return self.renderToken(tokens, index, options);
  };

  md.core.ruler.after('block', 'source_line_attrs', (state) => {
    state.tokens.forEach((token) => {
      if (sourceLineTokenTypes.has(token.type)) {
        tagSourceLine(token);
      }
    });
  });

  md.core.ruler.after('inline', 'source_line_break_attrs', (state) => {
    state.tokens.forEach((token) => {
      const firstSourceLine = token.map?.[0];
      if (token.type !== 'inline' || !token.children || typeof firstSourceLine !== 'number') {
        return;
      }

      let sourceLine = firstSourceLine + 1;
      token.children.forEach((child) => {
        if (child.type !== 'softbreak' && child.type !== 'hardbreak') {
          return;
        }

        sourceLine += 1;
        child.attrSet('data-source-line', String(sourceLine));
      });
    });
  });

  md.renderer.rules.softbreak = (tokens, index) => renderSourceLineBreak(tokens[index]);
  md.renderer.rules.hardbreak = (tokens, index) => renderSourceLineBreak(tokens[index]);

  md.renderer.rules.fence = (tokens, index, options, env) => {
    const token = tokens[index];
    const language = token.info.trim().split(/\s+/)[0] ?? '';
    const sourceLine = token.attrGet('data-source-line');
    const sourceLineAttr = sourceLine ? ` data-source-line="${sourceLine}"` : '';

    if (language.toLowerCase() === 'mermaid') {
      (env as MarkdownRenderEnv).mermaidCount += 1;
      return [
        `<div class="mermaid-panzoom"${sourceLineAttr} data-scale="1" data-x="0" data-y="0">`,
        '<div class="mermaid-actions" aria-label="Mermaid 图表操作">',
        '<button class="icon-button" type="button" data-mermaid-action="fullscreen" aria-label="全屏查看 Mermaid 图" title="全屏查看 Mermaid 图">⛶</button>',
        '<button class="icon-button" type="button" data-mermaid-action="download-svg" aria-label="导出 SVG" title="导出 SVG">↓</button>',
        '<button class="icon-button" type="button" data-mermaid-action="download-png" aria-label="导出 PNG" title="导出 PNG">▧</button>',
        '<button class="icon-button" type="button" data-mermaid-action="download-webp" aria-label="导出 WebP" title="导出 WebP">▣</button>',
        '</div>',
        `<pre class="mermaid">${escapeHtml(normalizeMermaidSource(token.content))}</pre>`,
        '</div>',
      ].join('');
    }

    return renderCopyableCodeBlock(token.content, language, sourceLine);
  };

  md.renderer.rules.code_block = (tokens, index) => {
    const token = tokens[index];
    return renderCopyableCodeBlock(token.content, '', token.attrGet('data-source-line'));
  };

  md.renderer.rules.table_open = (tokens, index, options, env, self) => {
    const sourceLine = tokens[index].attrGet('data-source-line');
    const sourceLineAttr = sourceLine ? ` data-source-line="${sourceLine}"` : '';
    return `<div class="markdown-table-frame"${sourceLineAttr}>${self.renderToken(tokens, index, options)}`;
  };

  md.renderer.rules.table_close = (tokens, index, options, env, self) => {
    return `${self.renderToken(tokens, index, options)}</div>`;
  };
}

configureMarkdownParser(markdownParser);

export interface RenderedMarkdownDocument {
  html: string;
  headings: HeadingNode[];
  mermaidCount: number;
}

export function buildHeadingTree(markdown: string): HeadingNode[] {
  const tokens = markdownParser.parse(markdown, {});
  const state: HeadingTreeState = {
    roots: [],
    stack: [],
    slug: createSlugger(),
  };

  tokens.forEach((token, index) => {
    if (token.type !== 'heading_open') {
      return;
    }
    pushHeadingNode(state, Number(token.tag.slice(1)), plainText(tokens, index));
  });

  return state.roots;
}

export function filterHeadingTree(nodes: HeadingNode[], query: string): HeadingNode[] {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) {
    return nodes;
  }

  return nodes.flatMap((node) => {
    const children = filterHeadingTree(node.children, normalizedQuery);
    const matches = node.title.toLowerCase().includes(normalizedQuery);

    if (!matches && children.length === 0) {
      return [];
    }

    return [
      {
        ...node,
        collapsed: false,
        children,
      },
    ];
  });
}

export function renderMarkdownDocument(markdown: string): RenderedMarkdownDocument {
  const env: MarkdownRenderEnv = {
    roots: [],
    stack: [],
    slug: createSlugger(),
    strongBoundaryMarker: createStrongBoundaryMarker(markdown),
    mermaidCount: 0,
  };
  const normalizedMarkdown = normalizeStrongEmphasisSpacing(markdown, env.strongBoundaryMarker);
  const html = markdownParser.render(normalizedMarkdown, env).replaceAll(env.strongBoundaryMarker, '');
  return {
    html,
    headings: env.roots,
    mermaidCount: env.mermaidCount,
  };
}

export function renderMarkdown(markdown: string): string {
  return renderMarkdownDocument(markdown).html;
}
