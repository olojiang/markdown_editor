import { describe, expect, it } from 'vitest';
import {
  applyCollapsedState,
  collectCollapsibleHeadingIds,
  flattenHeadingIds,
} from '@/renderer/lib/heading-tree';
import type { HeadingNode } from '@/renderer/lib/markdown';

const tree: HeadingNode[] = [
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
];

describe('heading tree helpers', () => {
  it('marks headings as collapsed from the selected id set', () => {
    const result = applyCollapsedState(tree, new Set(['guide', 'pnpm']));

    expect(result[0].collapsed).toBe(true);
    expect(result[0].children[0].collapsed).toBe(false);
    expect(result[0].children[0].children[0].collapsed).toBe(true);
    expect(result[0].children[1].collapsed).toBe(false);
    expect(tree[0].collapsed).toBe(false);
  });

  it('collects only headings that have children', () => {
    const ids = new Set<string>();
    collectCollapsibleHeadingIds(tree, ids);

    expect([...ids]).toEqual(['guide', 'install']);
  });

  it('flattens all heading ids including leaf headings', () => {
    expect([...flattenHeadingIds(tree)]).toEqual(['guide', 'install', 'pnpm', 'usage']);
  });
});
