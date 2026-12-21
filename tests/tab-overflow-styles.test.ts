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

describe('tab bar overflow styles', () => {
  it('hides the native horizontal scrollbar on the tab track', async () => {
    const css = await compiledStyles();

    expect(css).toMatch(/\.tabbar__track\s*\{[^}]*scrollbar-width:\s*none/);
    expect(css).toMatch(/\.tabbar__track::-webkit-scrollbar\s*\{[^}]*display:\s*none/);
  });

  it('lets tabs shrink well below the previous 120px floor', async () => {
    const css = await compiledStyles();
    const tabButtonBlock = css.match(/\.tab-button\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(tabButtonBlock).toMatch(/flex-shrink:\s*1|flex:\s*0\s+1/);
    expect(Number(tabButtonBlock.match(/min-width:\s*(\d+)px/)?.[1])).toBeLessThanOrEqual(88);
  });
});
