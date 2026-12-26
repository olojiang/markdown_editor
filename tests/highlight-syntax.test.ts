import { afterEach, describe, expect, it, vi } from 'vitest';
import { highlightSyntax } from '@/renderer/lib/markdown';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('highlightSyntax', () => {
  it('highlights javascript tokens and escapes html', () => {
    const html = highlightSyntax('const value = print("<tag>") // note', 'javascript');

    expect(html).toBe([
      '<span class="code-token code-token-keyword">const</span>',
      ' value ',
      '<span class="code-token code-token-operator">=</span>',
      ' ',
      '<span class="code-token code-token-builtin">print</span>',
      '<span class="code-token code-token-operator">(</span>',
      '<span class="code-token code-token-string">&quot;&lt;tag&gt;&quot;</span>',
      '<span class="code-token code-token-operator">)</span>',
      ' ',
      '<span class="code-token code-token-comment">// note</span>',
    ].join(''));
  });

  it('detects function calls across whitespace and python triple-quoted strings', () => {
    const js = highlightSyntax('run \n  (value)', 'javascript');
    expect(js).toContain('<span class="code-token code-token-function">run</span>');

    const python = highlightSyntax('"""doc"""\nreturn 0x1f', 'python');
    expect(python).toContain('<span class="code-token code-token-string">&quot;&quot;&quot;doc&quot;&quot;&quot;</span>');
    expect(python).toContain('<span class="code-token code-token-keyword">return</span>');
    expect(python).toContain('<span class="code-token code-token-number">0x1f</span>');
  });

  it('caches results per language and content with bounded lru eviction', () => {
    const execSpy = vi.spyOn(RegExp.prototype, 'exec');

    highlightSyntax('const alpha = 1;', 'javascript');
    const callsAfterFirstHighlight = execSpy.mock.calls.length;
    expect(callsAfterFirstHighlight).toBeGreaterThan(0);

    highlightSyntax('const alpha = 1;', 'javascript');
    expect(execSpy.mock.calls.length).toBe(callsAfterFirstHighlight);

    for (let index = 0; index < 100; index += 1) {
      highlightSyntax(`const value${index} = ${index};`, 'javascript');
    }
    execSpy.mockClear();
    highlightSyntax('const alpha = 1;', 'javascript');
    expect(execSpy.mock.calls.length).toBeGreaterThan(0);
  });
});
