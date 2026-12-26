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

describe('icon button visual system', () => {
  it('renders icon buttons without borders and a transparent resting state', async () => {
    const css = await compiledStyles();
    const base = ruleBody(css, '.icon-button');

    expect(base).toMatch(/border:\s*0;/);
    expect(base).toMatch(/background:\s*transparent;/);
    expect(base).toMatch(/color:\s*var\(--text-muted\);/);
    expect(base).toMatch(/border-radius:\s*8px;/);
    expect(base).toMatch(/transition:/);
    expect(base).toMatch(/background-color/);
    expect(base).toMatch(/color/);
  });

  it('gives hover, press, active, and focus feedback through tokens', async () => {
    const css = await compiledStyles();

    expect(ruleBody(css, '.icon-button:hover:not(:disabled)')).toMatch(/background:\s*var\(--icon-hover-bg\);/);
    expect(ruleBody(css, '.icon-button:hover:not(:disabled)')).toMatch(/color:\s*var\(--text\);/);
    expect(ruleBody(css, '.icon-button:active:not(:disabled)')).toMatch(/transform:\s*scale\(0\.94\);/);
    expect(ruleBody(css, '.icon-button:active:not(:disabled)')).toMatch(/background:\s*var\(--icon-active-pressed-bg\);/);
    expect(ruleBody(css, '.icon-button.active')).toMatch(/background:\s*var\(--icon-active-bg\);/);
    expect(ruleBody(css, '.icon-button.active')).toMatch(/color:\s*var\(--accent\);/);
    expect(ruleBody(css, '.icon-button.active:hover:not(:disabled)')).toMatch(/background:\s*var\(--icon-active-hover-bg\);/);
    expect(ruleBody(css, '.icon-button:focus-visible')).toMatch(/box-shadow:\s*var\(--shadow-focus\);/);
  });

  it('keeps disabled icon buttons flat and removes motion when requested', async () => {
    const css = await compiledStyles();

    const disabled = ruleBody(css, '.icon-button:disabled,\n.icon-button:disabled:hover');
    const normalizedDisabled = disabled || `${ruleBody(css, '.icon-button:disabled')} ${ruleBody(css, '.icon-button:disabled:hover')}`;
    expect(normalizedDisabled).toMatch(/background:\s*transparent;/);
    expect(normalizedDisabled).toMatch(/transform:\s*none;/);
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.icon-button(?:,\s*\.scroll-top-button)?\s*\{[^}]*transition:\s*none;/,
    );
  });

  it('defines icon button state tokens for every theme', async () => {
    const css = await compiledStyles();
    const root = ruleBody(css, ':root');
    const dark = ruleBody(css, '.theme-dark');
    const eye = ruleBody(css, '.theme-eye');

    for (const theme of [root, dark, eye]) {
      expect(theme).toMatch(/--icon-hover-bg:/);
      expect(theme).toMatch(/--icon-active-bg:/);
      expect(theme).toMatch(/--icon-active-hover-bg:/);
      expect(theme).toMatch(/--icon-active-pressed-bg:/);
    }
  });

  it('never re-adds a visible border to icon button variants', async () => {
    const css = await compiledStyles();
    const iconButtonRules = css.match(/[^{}]*\.icon-button[^{}]*\{[^}]*\}/g) ?? [];
    const bordered = iconButtonRules.filter((rule) => /border:\s*(?!0\b|none\b)[^;]*solid/.test(rule));

    expect(bordered).toEqual([]);
  });
});
