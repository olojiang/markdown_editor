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
  const rules = css.match(/[^{}@]+\{[^{}]*\}/g) ?? [];
  return rules
    .filter((rule) => rule.slice(0, rule.indexOf('{')).split(',').map((part) => part.trim()).includes(selector))
    .map((rule) => rule.slice(rule.indexOf('{') + 1, -1))
    .join('\n');
}

describe('heading dropdown styles', () => {
  it('renders the teleported menu as a fixed scrollable popover above the toolbar', async () => {
    const css = await compiledStyles();
    const menu = ruleBody(css, '.heading-dropdown-menu');

    expect(menu).toMatch(/position:\s*fixed;/);
    expect(menu).toMatch(/z-index:\s*40;/);
    expect(menu).toMatch(/overflow-y:\s*auto;/);
    expect(menu).toMatch(/width:\s*208px;/);
  });

  it('lays out each option with a check slot, label, and visible shortcut keycap', async () => {
    const css = await compiledStyles();
    const option = ruleBody(css, '.heading-dropdown-menu .heading-option');
    const shortcut = ruleBody(css, '.heading-dropdown-menu .heading-option-shortcut');
    const check = ruleBody(css, '.heading-dropdown-menu .heading-option-check');

    expect(option).toMatch(/align-items:\s*center;/);
    expect(option).toMatch(/display:\s*flex;/);
    expect(option).toMatch(/justify-content:\s*space-between;/);
    expect(option).toMatch(/min-height:\s*34px;/);
    expect(shortcut).toMatch(/font-family:\s*"SFMono-Regular"/);
    expect(shortcut).toMatch(/font-size:\s*11px;/);
    expect(shortcut).toMatch(/white-space:\s*nowrap;/);
    expect(check).toMatch(/stroke:\s*currentColor;/);
  });

  it('gives trigger, hover, active, and focus-visible feedback through tokens', async () => {
    const css = await compiledStyles();

    expect(ruleBody(css, '.heading-dropdown .heading-dropdown-trigger[aria-expanded="true"]')).toMatch(/background:\s*var\(--icon-hover-bg\);/);
    expect(ruleBody(css, '.heading-dropdown-menu .heading-option:hover')).toMatch(/background:\s*var\(--icon-hover-bg\);/);
    expect(ruleBody(css, '.heading-dropdown-menu .heading-option:focus-visible')).toMatch(/box-shadow:\s*var\(--shadow-focus\);/);
    expect(ruleBody(css, '.heading-dropdown-menu .heading-option.active')).toMatch(/color:\s*var\(--accent\);/);
  });

  it('removes the old native heading select styles', async () => {
    const css = await compiledStyles();

    expect(css).not.toMatch(/\.heading-select\b/);
  });
});
