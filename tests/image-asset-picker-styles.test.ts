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
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  return match?.[1] ?? '';
}

describe('image asset picker styles', () => {
  it('renders compact thumbnail previews in a horizontal strip', async () => {
    const css = await compiledStyles();
    const strip = ruleBody(css, '.asset-tools .asset-thumbnails');
    const thumb = ruleBody(css, '.asset-tools .asset-thumb');
    const image = ruleBody(css, '.asset-tools .asset-thumb img');

    expect(strip).toMatch(/display:\s*flex;/);
    expect(strip).toMatch(/overflow-x:\s*auto;/);
    expect(strip).toMatch(/scrollbar-width:\s*none;/);
    expect(thumb).toMatch(/height:\s*30px;/);
    expect(thumb).toMatch(/width:\s*42px;/);
    expect(thumb).toMatch(/overflow:\s*hidden;/);
    expect(image).toMatch(/object-fit:\s*cover;/);
    expect(image).toMatch(/height:\s*100%;/);
    expect(image).toMatch(/width:\s*100%;/);
  });

  it('gives hover, active, and focus-visible feedback through tokens', async () => {
    const css = await compiledStyles();

    expect(ruleBody(css, '.asset-tools .asset-thumb:hover')).toMatch(/background:\s*var\(--icon-hover-bg\);/);
    expect(ruleBody(css, '.asset-tools .asset-thumb:focus-visible')).toMatch(/box-shadow:\s*var\(--shadow-focus\);/);
    expect(ruleBody(css, '.asset-tools .asset-thumb.active')).toMatch(/box-shadow:\s*0 0 0 2px var\(--accent\);/);
  });

  it('removes the old filename select styles', async () => {
    const css = await compiledStyles();

    expect(css).not.toMatch(/\.asset-tools\s+select\s*\{/);
  });
});
