import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readStylesSource } from './style-source';

interface IconButtonExpectation {
  file: string;
  testId: string;
}

const TOOLBAR_ICON_BUTTONS: IconButtonExpectation[] = [
  { file: 'src/renderer/App.vue', testId: 'rich-paste-off' },
  { file: 'src/renderer/App.vue', testId: 'rich-paste-on' },
  { file: 'src/renderer/App.vue', testId: 'image-upload-local' },
  { file: 'src/renderer/App.vue', testId: 'image-upload-cloud' },
  { file: 'src/renderer/App.vue', testId: 'bookmark-view-all' },
  { file: 'src/renderer/App.vue', testId: 'bookmark-view-current' },
  { file: 'src/renderer/components/SearchPanel.vue', testId: 'file-search-regex' },
  { file: 'src/renderer/components/SearchPanel.vue', testId: 'file-search-run' },
  { file: 'src/renderer/components/SearchPanel.vue', testId: 'file-search-scope-opened' },
  { file: 'src/renderer/components/SearchPanel.vue', testId: 'file-search-scope-folder' },
];

function buttonTag(source: string, testId: string): string {
  const match = source.match(new RegExp(`<button(?:(?!>).)*data-testid="${testId}"(?:(?!>).)*>`, 's'));
  return match?.[0] ?? '';
}

describe('icon button markup', () => {
  it('uses icon buttons with hover tooltips for toolbar actions instead of plain text buttons', () => {
    const sources = new Map<string, string>();
    const failures: string[] = [];

    for (const { file, testId } of TOOLBAR_ICON_BUTTONS) {
      const source = sources.get(file) ?? fs.readFileSync(file, 'utf8');
      sources.set(file, source);
      const tag = buttonTag(source, testId);
      if (!/\bclass="[^"]*\bicon-button\b[^"]*"/.test(tag) || !/\btitle="/.test(tag)) {
        failures.push(`${file}:${testId}`);
      }
    }

    expect(failures).toEqual([]);
  });

  it('does not leave dead mode-button styles behind', () => {
    const stylesSource = readStylesSource();

    expect(stylesSource).not.toMatch(/\.mode-button\b/);
  });
});
