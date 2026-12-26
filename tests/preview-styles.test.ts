import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('preview styles', () => {
  it('keeps automatic table-of-contents scrolling instant', () => {
    const stylesSource = fs.readFileSync('src/renderer/styles.less', 'utf8');
    const tocStart = stylesSource.indexOf('.toc-content {');
    const tocEnd = stylesSource.indexOf('\n}', tocStart);

    expect(stylesSource.slice(tocStart, tocEnd)).toMatch(/scroll-behavior:\s*auto;/);
  });

  it('keeps Markdown heading sizes descending inside the article preview', () => {
    const stylesSource = fs.readFileSync('src/renderer/styles.less', 'utf8');
    const previewStart = stylesSource.indexOf('.preview {');
    const previewEnd = stylesSource.indexOf('.html-preview-frame', previewStart);
    const previewStyles = stylesSource.slice(previewStart, previewEnd);
    const headingSizes = Array.from(previewStyles.matchAll(/h([1-6])\s*\{\s*[^}]*font-size:\s*([0-9.]+)em;/g))
      .sort((left, right) => Number(left[1]) - Number(right[1]))
      .map((match) => Number(match[2]));

    expect(headingSizes).toHaveLength(6);
    expect(headingSizes).toEqual([...headingSizes].sort((left, right) => right - left));
  });

  it('keeps nested Markdown list indentation compact in the article preview', () => {
    const stylesSource = fs.readFileSync('src/renderer/styles.less', 'utf8');
    const previewStart = stylesSource.indexOf('.preview {');
    const previewEnd = stylesSource.indexOf('.html-preview-frame', previewStart);
    const previewStyles = stylesSource.slice(previewStart, previewEnd);

    expect(previewStyles).toContain('padding-left: 1.35em;');
    expect(previewStyles).toContain('li > ul,');
    expect(previewStyles).toContain('padding-left: 1.1em;');
  });

  it('keeps long Markdown cell values from squeezing neighboring columns', () => {
    const stylesSource = fs.readFileSync('src/renderer/styles.less', 'utf8');
    const previewStart = stylesSource.indexOf('.preview {');
    const previewEnd = stylesSource.indexOf('.html-preview-frame', previewStart);
    const previewStyles = stylesSource.slice(previewStart, previewEnd);

    expect(previewStyles).toMatch(/table-layout:\s*fixed;/);
    expect(previewStyles).toMatch(/\.markdown-table-resizer/);
    expect(previewStyles).toMatch(/cursor:\s*col-resize;/);
    expect(previewStyles).toMatch(/td[\s\S]*?overflow-wrap:\s*anywhere;/);
  });

  it('lets Mermaid diagram indicators use available toolbar space without a native scrollbar', () => {
    const stylesSource = fs.readFileSync('src/renderer/styles.less', 'utf8');
    const indicatorsStart = stylesSource.indexOf('.mermaid-page-indicators {');
    const indicatorsEnd = stylesSource.indexOf('\n}', indicatorsStart);
    const indicatorsStyles = stylesSource.slice(indicatorsStart, indicatorsEnd);

    expect(indicatorsStyles).not.toMatch(/max-width:\s*min\(\s*32vw/);
    expect(indicatorsStyles).toMatch(/min-width:\s*0;/);
    expect(indicatorsStyles).toMatch(/scrollbar-width:\s*none;/);
    expect(indicatorsStyles).toMatch(/&::-webkit-scrollbar\s*\{[^}]*display:\s*none;/);
  });

  it('scales fullscreen Mermaid diagrams to fill the modal viewport', () => {
    const stylesSource = fs.readFileSync('src/renderer/styles.less', 'utf8');
    const canvasStart = stylesSource.indexOf('.mermaid-modal-canvas {');
    const canvasEnd = stylesSource.indexOf('.image-modal-canvas {', canvasStart);
    const canvasStyles = stylesSource.slice(canvasStart, canvasEnd);

    expect(canvasStyles).not.toContain('1120px');
    expect(canvasStyles).toMatch(/height:\s*100%;/);
    expect(canvasStyles).toMatch(/width:\s*100%;/);
    expect(canvasStyles).toMatch(/svg\s*\{[\s\S]*height:\s*100%;/);
    expect(canvasStyles).toMatch(/svg\s*\{[\s\S]*width:\s*100%;/);
    expect(canvasStyles).toMatch(/max-width:\s*none\s*!important;/);
    expect(canvasStyles).toMatch(/max-height:\s*none\s*!important;/);
  });
});
