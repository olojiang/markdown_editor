import { describe, expect, it } from 'vitest';
import { buildHeadingTree, filterHeadingTree, normalizeMermaidSource, renderMarkdown, renderMarkdownDocument } from '@/renderer/lib/markdown';

describe('buildHeadingTree', () => {
  it('returns collapsible heading nodes with stable slugs', () => {
    const tree = buildHeadingTree('# Guide\n\n## Install\n\n### pnpm\n\n## Usage');

    expect(tree).toEqual([
      {
        id: 'guide',
        level: 1,
        title: 'Guide',
        collapsed: false,
        children: [
          {
            id: 'install',
            level: 2,
            title: 'Install',
            collapsed: false,
            children: [
              {
                id: 'pnpm',
                level: 3,
                title: 'pnpm',
                collapsed: false,
                children: [],
              },
            ],
          },
          {
            id: 'usage',
            level: 2,
            title: 'Usage',
            collapsed: false,
            children: [],
          },
        ],
      },
    ]);
  });

  it('keeps duplicate headings addressable', () => {
    const tree = buildHeadingTree('# API\n\n## API\n\n## API');

    expect(tree[0].id).toBe('api');
    expect(tree[0].children.map((node) => node.id)).toEqual(['api-1', 'api-2']);
  });
});

describe('renderMarkdown', () => {
  it('renders strong text when a closing delimiter has whitespace before it', () => {
    const html = renderMarkdown('**类型安全约束答案形式，不保证语义正确。 ** **候选分数总为 100%，不等于现实正确率 100%。**');

    expect(html.match(/<strong>/g)).toHaveLength(2);
    expect(html).not.toContain('**');
    expect(html).toContain('<strong>类型安全约束答案形式，不保证语义正确。</strong>');
  });

  it('renders Chinese emphasis before punctuation-adjacent CJK text', () => {
    const html = renderMarkdown([
      '**NanoJev 适合“问题明确、答案类型有限，代码要据此分支”的判断任务。**它不负责长篇生成。',
      '**优先考虑：**高频、结构化；',
      '**先别选它：**要生成自然语言报告。',
    ].join('\n'));

    expect(html.match(/<strong>/g)).toHaveLength(3);
    expect(html).toContain('<strong>NanoJev 适合“问题明确、答案类型有限，代码要据此分支”的判断任务。</strong>它');
    expect(html).toContain('<strong>优先考虑：</strong>高频、结构化；');
    expect(html).toContain('<strong>先别选它：</strong>要生成自然语言报告。');
    expect(html).not.toContain('**');
    expect(html).not.toMatch(/[\uE000-\uF8FF]/u);
  });

  it('does not normalize strong delimiters inside code', () => {
    const html = renderMarkdown('`** literal **`\n\n```text\n** literal **\n```');

    expect(html).toContain('<code>** literal **</code>');
    expect(html).toContain('<code>** literal **');
  });

  it('renders headings with ids and replaces mermaid fences with diagrams', () => {
    const html = renderMarkdown('# Flow\n\n```mermaid\ngraph TD\nA-->B\n```');

    expect(html).toContain('id="flow"');
    expect(html).toContain('data-source-line="1"');
    expect(html).toContain('class="mermaid"');
    expect(html).toContain('data-mermaid-action="fullscreen"');
    expect(html).toContain('data-mermaid-action="download-svg"');
    expect(html).toContain('data-mermaid-action="download-png"');
    expect(html).toContain('data-mermaid-action="download-webp"');
    expect(html).toContain('graph TD');
  });

  it('normalizes sequence diagram message text that Mermaid parses as syntax', () => {
    const source = `sequenceDiagram
A->>B: evaluate_script("(() => { const el = ...; el.dispatchEvent(new MouseEvent('click',...)); })()")`;

    expect(normalizeMermaidSource(source)).toContain('MouseEvent(\'click\'，…)');
    expect(renderMarkdown(`\`\`\`mermaid\n${source}\n\`\`\``)).toContain('⇒');
  });

  it('quotes flowchart labels with punctuation for Mermaid compatibility', () => {
    const source = `flowchart LR
    A[任何内容] --> B[抓取 / 转写 / OCR / 转 Markdown]
    B --> C{可接受 NotebookLM / 第三方服务?}`;

    expect(normalizeMermaidSource(source)).toContain('A["任何内容"]');
    expect(normalizeMermaidSource(source)).toContain('B["抓取 / 转写 / OCR / 转 Markdown"]');
    expect(normalizeMermaidSource(source)).toContain('C{"可接受 NotebookLM / 第三方服务?"}');
  });

  it('quotes quadrant chart labels that Mermaid rejects when unquoted', () => {
    const source = `quadrantChart
    title 使用价值 vs 风险
    x-axis 低风险 --> 高风险
    y-axis 低价值 --> 高价值
    quadrant-1 谨慎使用
    普通网页摘要: [0.2, 0.35]`;

    expect(normalizeMermaidSource(source)).toContain('x-axis "低风险" --> "高风险"');
    expect(normalizeMermaidSource(source)).toContain('y-axis "低价值" --> "高价值"');
    expect(normalizeMermaidSource(source)).toContain('quadrant-1 "谨慎使用"');
    expect(normalizeMermaidSource(source)).toContain('"普通网页摘要": [0.2, 0.35]');
  });

  it('adds source line anchors to rendered block elements', () => {
    const html = renderMarkdown('# Title\n\nParagraph\n\n## Section');

    expect(html).toContain('data-source-line="1"');
    expect(html).toContain('data-source-line="3"');
    expect(html).toContain('data-source-line="5"');
  });

  it('preserves physical line breaks inside preview paragraphs', () => {
    const html = renderMarkdown('/Volumes/pm9a1_1T/Twitter 259.964g\n/Volumes/pm9a1_1T/Study 137.105g');

    expect(html).toContain('/Volumes/pm9a1_1T/Twitter 259.964g<br data-source-line="2">');
    expect(html).toContain('/Volumes/pm9a1_1T/Study 137.105g');
  });

  it('adds source-line anchors to soft breaks for bidirectional scroll syncing', () => {
    const html = renderMarkdown('first line\nsecond line\nthird line');

    expect(html).toContain('<br data-source-line="2">');
    expect(html).toContain('<br data-source-line="3">');
  });

  it('marks rendered links for external browser handling', () => {
    const html = renderMarkdown('[Apple](https://apple.com/account)');

    expect(html).toContain('href="https://apple.com/account"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('leaves same-document anchor links in the preview', () => {
    const html = renderMarkdown('[Jump](#title)');

    expect(html).toContain('href="#title"');
    expect(html).not.toContain('target="_blank"');
  });

  it('wraps tables in a scrollable presentation frame', () => {
    const html = renderMarkdown('| Scene | Why |\n| --- | --- |\n| Daily work | Fast search |');

    expect(html).toContain('class="markdown-table-frame"');
    expect(html).toContain('<table data-source-line="1">');
    expect(html).toContain('<th>Scene</th>');
    expect(html).toContain('<td>Daily work</td>');
  });

  it('wraps regular code blocks with a copy action', () => {
    const html = renderMarkdown('```python\nprint("hello")\n```\n\n    indented()');

    expect(html).toContain('class="markdown-code-frame"');
    expect(html).toContain('data-code-action="copy"');
    expect(html).toContain('aria-label="复制代码"');
    expect(html).toContain('class="language-python"');
    expect(html).toContain('code-token-builtin">print</span>');
    expect(html).toContain('code-token-string">&quot;hello&quot;</span>');
    expect(html).toContain('code-token-function">indented</span>');
  });

  it('adds syntax token spans without removing the copyable text', () => {
    const html = renderMarkdown('```python\nimport math\n# comment\nreturn None\n```');

    expect(html).toContain('code-token-keyword">import</span>');
    expect(html).toContain('code-token-comment"># comment</span>');
    expect(html).toContain('code-token-keyword">return</span>');
    expect(html).toContain('code-token-literal">None</span>');
  });
});

describe('filterHeadingTree', () => {
  it('keeps matching headings and their parents visible', () => {
    const tree = buildHeadingTree('# Guide\n\n## Install\n\n## Usage');

    expect(filterHeadingTree(tree, 'usage')).toEqual([
      {
        id: 'guide',
        level: 1,
        title: 'Guide',
        collapsed: false,
        children: [
          {
            id: 'usage',
            level: 2,
            title: 'Usage',
            collapsed: false,
            children: [],
          },
        ],
      },
    ]);
  });
});

describe('renderMarkdownDocument', () => {
  it('renders HTML and heading tree with matching ids in one call', () => {
    const source = '# API\n\n## Install\n\n## API\n\n```mermaid\ngraph TD\nA-->B\n```';
    const result = renderMarkdownDocument(source);

    expect(result.headings).toEqual(buildHeadingTree(source));
    expect(result.headings[0].children.map((node) => node.id)).toEqual(['install', 'api-1']);
    expect(result.html).toContain('id="api-1"');
    expect(result.html).toContain('id="install"');
    expect(result.mermaidCount).toBe(1);
  });

  it('reports zero mermaid diagrams for documents without mermaid fences', () => {
    const result = renderMarkdownDocument('# Plain\n\ntext\n\n```js\nconst a = 1\n```');

    expect(result.mermaidCount).toBe(0);
  });

  it('uses plain heading text (including inline formatting) as titles', () => {
    const result = renderMarkdownDocument('# **Bold** `code`');

    expect(result.headings[0].title).toBe('Bold code');
    expect(result.html).toContain('id="bold-code"');
  });

  it('keeps per-render slug state isolated across alternating render calls', () => {
    const first = renderMarkdownDocument('# API\n\n## API');
    const markdown = renderMarkdown('# API\n\n## API');
    const second = renderMarkdownDocument('# API\n\n## API');

    expect(first.headings[0].children[0].id).toBe('api-1');
    expect(second.headings[0].children[0].id).toBe('api-1');
    expect(markdown).toContain('id="api"');
    expect(markdown).toContain('id="api-1"');
    expect(markdown.match(/id="api-2"/)).toBeNull();
  });
});
