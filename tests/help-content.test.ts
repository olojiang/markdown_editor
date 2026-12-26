import { describe, expect, it } from 'vitest';
import { buildHelpGroups } from '@/renderer/lib/help-content';

describe('help content', () => {
  it('builds localized groups using the provided shortcut modifiers', () => {
    const groups = buildHelpGroups('Cmd', 'Opt');

    expect(groups.map((group) => group.title)).toEqual(['文件', '编辑', '格式化', '插入与资源', '视图']);
    expect(groups[0].items[0]).toMatchObject({ label: '新建 Markdown', shortcut: 'Cmd+T' });
    expect(groups[2].items[0]).toMatchObject({ label: '标题 H1~H4 / 正文', shortcut: 'Cmd+Opt+1~4/0' });
    expect(groups[3].items[0]).toMatchObject({ label: '表格 / 链接', shortcut: 'Cmd+K' });
  });

  it('switches shortcuts for non-mac platforms', () => {
    const groups = buildHelpGroups('Ctrl', 'Alt');

    expect(groups[0].items[1].shortcut).toBe('Ctrl+O');
    expect(groups[2].items[4].shortcut).toBe('Ctrl+Alt+Shift+C');
  });
});
