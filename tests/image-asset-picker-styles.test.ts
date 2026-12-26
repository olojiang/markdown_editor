import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const less = createRequire(import.meta.url)('less') as {
  render(source: string): Promise<{ css: string }>;
};

async function compiledStyles(): Promise<string> {
  const source = readFileSync(resolve(process.cwd(), 'src/renderer/styles.less'), 'utf8');
  const { css } = await less.render(source);
  return css;
}

function ruleBody(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const match = css.match(new RegExp(`${escaped}(?=[,\\s{])[^{}]*\\{([^}]*)\\}`));
  return match?.[1] ?? '';
}

describe('image asset picker styles', () => {
  it('keeps the toolbar trigger compact with a small preview', async () => {
    const css = await compiledStyles();
    const trigger = ruleBody(css, '.asset-tools .asset-picker-trigger');
    const preview = ruleBody(css, '.asset-tools .asset-picker-preview');
    const previewImage = ruleBody(css, '.asset-tools .asset-picker-preview img');

    expect(trigger).toMatch(/height:\s*34px;/);
    expect(trigger).toMatch(/border:\s*0;/);
    expect(preview).toMatch(/width:\s*42px;/);
    expect(preview).toMatch(/height:\s*30px;/);
    expect(preview).toMatch(/overflow:\s*hidden;/);
    expect(previewImage).toMatch(/object-fit:\s*cover;/);
  });

  it('positions the teleported dropdown as a fixed scrollable thumbnail grid', async () => {
    const css = await compiledStyles();
    const popover = ruleBody(css, '.asset-picker-popover');
    const list = ruleBody(css, '.asset-picker-popover .asset-picker-options');
    const thumb = ruleBody(css, '.asset-picker-popover .asset-thumb');
    const image = ruleBody(css, '.asset-picker-popover .asset-thumb img');

    expect(popover).toMatch(/position:\s*fixed;/);
    expect(popover).toMatch(/z-index:\s*40;/);
    expect(popover).toMatch(/width:\s*248px;/);
    expect(list).toMatch(/display:\s*grid;/);
    expect(list).toMatch(/overflow-y:\s*auto;/);
    expect(thumb).toMatch(/height:\s*44px;/);
    expect(thumb).toMatch(/overflow:\s*hidden;/);
    expect(image).toMatch(/object-fit:\s*cover;/);
    expect(image).toMatch(/width:\s*100%;/);
  });

  it('gives hover, active, and focus-visible feedback through tokens', async () => {
    const css = await compiledStyles();

    expect(ruleBody(css, '.asset-tools .asset-picker-trigger:hover')).toMatch(/background:\s*var\(--icon-hover-bg\);/);
    expect(ruleBody(css, '.asset-picker-popover .asset-thumb:hover')).toMatch(/background:\s*var\(--icon-hover-bg\);/);
    expect(ruleBody(css, '.asset-picker-popover .asset-thumb:focus-visible')).toMatch(/box-shadow:\s*var\(--shadow-focus\);/);
    expect(ruleBody(css, '.asset-picker-popover .asset-thumb.active')).toMatch(/box-shadow:\s*0 0 0 2px var\(--accent\);/);
  });

  it('removes the old filename select and inline strip styles', async () => {
    const css = await compiledStyles();

    expect(css).not.toMatch(/\.asset-tools\s+select\s*\{/);
    expect(css).not.toMatch(/\.asset-tools\s+\.asset-thumbnails\s*\{/);
  });
});
