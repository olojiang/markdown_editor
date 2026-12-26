import { describe, expect, it } from 'vitest';
import {
  addFileScrollPosition,
  addRecentFile,
  bookmarkFileKey,
  bookmarkTargetKey,
  createDefaultSession,
  findFileEncoding,
  findFileScrollPosition,
  rememberFileEncoding,
  maxFileScrollPositions,
  maxRecentFiles,
  mergeSession,
  normalizeBookmarks,
  normalizeFileEncodings,
  normalizeFileScrollPositions,
  normalizeSession,
  normalizeSessionTabs,
  removeRecentFile,
  renameSessionFileReferences,
} from '@/renderer/lib/session';

describe('session helpers', () => {
  it('persists only tab groups that reference open tabs and keeps collapse state', () => {
    const normalized = normalizeSession({
      ...createDefaultSession(),
      tabs: [{
        id: 'a', filePath: null, name: 'a.md', scrollTop: 0, editorScrollTop: 0,
        previewScrollTop: 0, tocScrollTop: 0, cursorPosition: { lineNumber: 1, column: 1 },
        activeHeadingId: '', collapsedHeadingIds: [], viewMode: 'preview',
        previewFullscreen: false,
      }],
      tabGroups: [{ id: 'work', name: ' Work ', tabIds: ['a', 'gone'], collapsed: true }],
    });

    expect(normalized.tabGroups).toEqual([{ id: 'work', name: 'Work', tabIds: ['a'], collapsed: true }]);
    expect(mergeSession(normalized, { tabs: [] }).tabGroups).toEqual([]);
  });

  it('keeps every saved document tab in the immutable startup restore snapshot', () => {
    const firstPath = '/docs/first.md';
    const secondPath = '/docs/second.md';
    const startupSession = normalizeSession({
      ...createDefaultSession(),
      tabs: [firstPath, secondPath].map((filePath) => ({
        id: `file:${filePath}`, filePath, name: filePath.split('/').at(-1)!, scrollTop: 0,
        editorScrollTop: 0, previewScrollTop: 0, tocScrollTop: 0,
        cursorPosition: { lineNumber: 1, column: 1 }, activeHeadingId: '', collapsedHeadingIds: [],
        viewMode: 'preview', previewFullscreen: false,
      })),
      activeTabId: `file:${secondPath}`,
    });

    expect(startupSession.tabs.map((tab) => tab.filePath)).toEqual([firstPath, secondPath]);
    expect(startupSession.activeTabId).toBe(`file:${secondPath}`);
  });

  it('moves saved session references to a renamed file without changing unrelated entries', () => {
    const oldPath = '/docs/readme.md';
    const nextPath = '/docs/guide.md';
    const session = {
      ...createDefaultSession(),
      recentFiles: [oldPath, '/docs/other.md'],
      bookmarks: [{
        id: 'bookmark-1',
        tabId: `file:${oldPath}`,
        filePath: oldPath,
        fileName: 'readme.md',
        lineNumber: 1,
        column: 1,
        excerpt: '# Readme',
        createdAt: 1,
        updatedAt: 2,
      }],
      fileEncodings: [
        { filePath: oldPath, encoding: 'gbk', customized: true, updatedAt: 3 },
        { filePath: '/docs/other.md', encoding: 'utf-8', customized: false, updatedAt: 4 },
      ],
      fileScrollPositions: [
        { filePath: oldPath, scrollTop: 42, updatedAt: 5 },
        { filePath: '/docs/other.md', scrollTop: 12, updatedAt: 6 },
      ],
    };

    expect(renameSessionFileReferences(session, oldPath, nextPath, 'guide.md')).toEqual({
      recentFiles: [nextPath, '/docs/other.md'],
      bookmarks: [expect.objectContaining({
        tabId: `file:${nextPath}`,
        filePath: nextPath,
        fileName: 'guide.md',
      })],
      fileEncodings: [
        { filePath: nextPath, encoding: 'gbk', customized: true, updatedAt: 3 },
        { filePath: '/docs/other.md', encoding: 'utf-8', customized: false, updatedAt: 4 },
      ],
      fileScrollPositions: [
        { filePath: nextPath, scrollTop: 42, updatedAt: 5 },
        { filePath: '/docs/other.md', scrollTop: 12, updatedAt: 6 },
      ],
    });
    expect(session.recentFiles).toContain(oldPath);
  });

  it('creates an empty session when no previous file exists', () => {
    expect(createDefaultSession()).toEqual({
      filePath: null,
      tabs: [],
      tabGroups: [],
      activeTabId: null,
      bookmarks: [],
      bookmarkViewMode: 'all',
      recentFiles: [],
      fileEncodings: [],
      fileScrollPositions: [],
      scrollTop: 0,
      tocWidth: 260,
      editorWidth: 560,
      viewMode: 'preview',
      editorPreferences: {
        autoSuggestionsEnabled: false,
        vimEnabled: false,
        configText: '{\n  "tabSize": 2,\n  "wordWrap": "on",\n  "minimap": false\n}',
        richTextPasteEnabled: false,
      },
      theme: 'light',
    });
  });

  it('updates the remembered file path and scroll position independently', () => {
    expect(
      mergeSession({ filePath: '/tmp/a.md', scrollTop: 10 }, { scrollTop: 42 }),
    ).toEqual({
      filePath: '/tmp/a.md',
      tabs: [],
      tabGroups: [],
      activeTabId: null,
      bookmarks: [],
      bookmarkViewMode: 'all',
      recentFiles: [],
      fileEncodings: [],
      fileScrollPositions: [],
      scrollTop: 42,
      tocWidth: 260,
      editorWidth: 560,
      viewMode: 'preview',
      editorPreferences: {
        autoSuggestionsEnabled: false,
        vimEnabled: false,
        configText: '{\n  "tabSize": 2,\n  "wordWrap": "on",\n  "minimap": false\n}',
        richTextPasteEnabled: false,
      },
      theme: 'light',
    });
  });

  it('normalizes persisted theme values', () => {
    expect(mergeSession({ theme: 'dark' }, {})).toEqual(
      expect.objectContaining({ theme: 'dark' }),
    );
    expect(mergeSession({ theme: 'eye' }, {})).toEqual(
      expect.objectContaining({ theme: 'eye' }),
    );
    expect(mergeSession({ theme: 'unknown' } as never, {})).toEqual(
      expect.objectContaining({ theme: 'light' }),
    );
  });

  it('normalizes separate tab scroll positions with legacy fallback', () => {
    expect(normalizeSessionTabs([
      { id: 'file:/docs/a.md', filePath: '/docs/a.md', name: 'a.md', scrollTop: 42 },
      {
        id: 'file:/docs/b.md',
        filePath: '/docs/b.md',
        name: 'b.md',
        scrollTop: 10,
        editorScrollTop: 20,
        previewScrollTop: 30,
        tocScrollTop: 40,
      },
    ])).toEqual([
      expect.objectContaining({
        scrollTop: 42,
        editorScrollTop: 42,
        previewScrollTop: 42,
        tocScrollTop: 0,
        viewMode: 'preview',
        previewFullscreen: false,
      }),
      expect.objectContaining({
        scrollTop: 10,
        editorScrollTop: 20,
        previewScrollTop: 30,
        tocScrollTop: 40,
        viewMode: 'preview',
        previewFullscreen: false,
      }),
    ]);
  });

  it('normalizes cursor and table-of-contents state independently for each tab', () => {
    expect(normalizeSessionTabs([
      {
        id: 'file:/docs/a.md',
        filePath: '/docs/a.md',
        name: 'a.md',
        scrollTop: 0,
        cursorPosition: { lineNumber: 8.9, column: 4.2 },
        activeHeadingId: 'alpha',
        collapsedHeadingIds: ['root', 'root', ''],
      },
      {
        id: 'file:/docs/b.md',
        filePath: '/docs/b.md',
        name: 'b.md',
        scrollTop: 0,
        cursorPosition: { lineNumber: -2, column: Number.NaN },
        activeHeadingId: 'beta',
        collapsedHeadingIds: ['other'],
      },
    ])).toEqual([
      expect.objectContaining({
        cursorPosition: { lineNumber: 8, column: 4 },
        activeHeadingId: 'alpha',
        collapsedHeadingIds: ['root'],
      }),
      expect.objectContaining({
        cursorPosition: { lineNumber: 1, column: 1 },
        activeHeadingId: 'beta',
        collapsedHeadingIds: ['other'],
      }),
    ]);
  });

  it('normalizes per-tab view state independently', () => {
    expect(normalizeSessionTabs([
      {
        id: 'file:/docs/edit.md',
        filePath: '/docs/edit.md',
        name: 'edit.md',
        scrollTop: 0,
        editorVisible: true,
        previewHidden: true,
      },
      {
        id: 'file:/docs/preview.md',
        filePath: '/docs/preview.md',
        name: 'preview.md',
        scrollTop: 0,
        previewFullscreen: true,
      },
    ])).toEqual([
      expect.objectContaining({
        viewMode: 'editor',
        previewFullscreen: false,
      }),
      expect.objectContaining({
        viewMode: 'preview',
        previewFullscreen: true,
      }),
    ]);
  });

  it('preserves per-tab editor width when present', () => {
    expect(normalizeSessionTabs([
      {
        id: 'file:/docs/a.md',
        filePath: '/docs/a.md',
        name: 'a.md',
        scrollTop: 0,
        editorWidth: 700,
      },
      {
        id: 'file:/docs/b.md',
        filePath: '/docs/b.md',
        name: 'b.md',
        scrollTop: 0,
      },
    ])).toEqual([
      expect.objectContaining({ editorWidth: 700 }),
      expect.objectContaining({ editorWidth: undefined }),
    ]);
  });

  it('clamps per-tab editor width to [320, 1200]', () => {
    expect(normalizeSessionTabs([
      { id: 'file:/docs/small.md', filePath: '/docs/small.md', name: 'small.md', scrollTop: 0, editorWidth: 50 },
      { id: 'file:/docs/big.md', filePath: '/docs/big.md', name: 'big.md', scrollTop: 0, editorWidth: 5000 },
    ])).toEqual([
      expect.objectContaining({ editorWidth: 320 }),
      expect.objectContaining({ editorWidth: 1200 }),
    ]);
  });

  it('uses legacy global view state as defaults for older persisted tabs', () => {
    const normalized = normalizeSession({
      editorVisible: true,
      previewHidden: true,
      tabs: [
        { id: 'file:/docs/legacy.md', filePath: '/docs/legacy.md', name: 'legacy.md', scrollTop: 0 },
      ],
    } as never);
    expect(normalized.viewMode).toBe('editor');
    expect(normalized).not.toHaveProperty('editorVisible');
    expect(normalized).not.toHaveProperty('previewHidden');
    expect(normalized.tabs).toEqual([
      expect.objectContaining({
        viewMode: 'editor',
        previewFullscreen: false,
      }),
    ]);
  });

  it('persists canonical viewMode and inherits defaults for new tabs', () => {
    const merged = mergeSession(
      { ...createDefaultSession(), viewMode: 'preview' },
      {
        viewMode: 'split',
        tabs: [{
          id: 'file:/docs/new.md',
          filePath: '/docs/new.md',
          name: 'new.md',
          scrollTop: 0,
        }],
      } as never,
    );

    expect(merged.viewMode).toBe('split');
    expect(merged.tabs[0]).toMatchObject({
      viewMode: 'split',
      previewFullscreen: false,
    });
    expect(merged.tabs[0]).not.toHaveProperty('editorVisible');
    expect(merged.tabs[0]).not.toHaveProperty('previewHidden');
  });

  it('normalizes legacy split flags to split view mode', () => {
    expect(normalizeSessionTabs([{
      id: 'file:/docs/split.md',
      filePath: '/docs/split.md',
      name: 'split.md',
      scrollTop: 0,
      editorVisible: true,
      previewHidden: false,
    }])).toEqual([
      expect.objectContaining({
        viewMode: 'split',
        previewFullscreen: false,
      }),
    ]);
  });

  it('normalizes bookmarks and remembers the bookmark view mode', () => {
    expect(mergeSession({
      bookmarkViewMode: 'current',
      bookmarks: [
        {
          id: 'first',
          tabId: 'file:/docs/a.md',
          filePath: 'file:///docs/a.md',
          fileName: 'a.md',
          lineNumber: 4.8,
          column: 2,
          excerpt: 'Alpha',
          createdAt: 10,
          updatedAt: 11,
        },
        {
          id: 'duplicate',
          tabId: 'file:/docs/a.md',
          filePath: '/docs/a.md',
          fileName: 'a.md',
          lineNumber: 4,
          column: 2,
          excerpt: 'Duplicate',
          createdAt: 12,
          updatedAt: 13,
        },
      ],
    }, {})).toEqual(expect.objectContaining({
      bookmarkViewMode: 'current',
      bookmarks: [
        expect.objectContaining({
          id: 'first',
          filePath: '/docs/a.md',
          lineNumber: 4,
          column: 2,
          excerpt: 'Alpha',
        }),
      ],
    }));

    expect(normalizeBookmarks([{ filePath: '/docs/missing-tab.md' }])).toEqual([]);
  });

  it('normalizes persisted Monaco and Vim editor preferences', () => {
    expect(mergeSession({
      editorPreferences: {
        vimEnabled: true,
        configText: '{ "tabSize": 4, "wordWrap": "off", "minimap": true }',
        richTextPasteEnabled: false,
        autoSuggestionsEnabled: false,
      },
    }, {})).toEqual(
      expect.objectContaining({
        editorPreferences: {
          vimEnabled: true,
          configText: '{ "tabSize": 4, "wordWrap": "off", "minimap": true }',
          richTextPasteEnabled: false,
          autoSuggestionsEnabled: false,
        },
      }),
    );

    expect(mergeSession({
      editorPreferences: {
        vimEnabled: 'yes',
        configText: 42,
        richTextPasteEnabled: 'no',
      },
    } as never, {})).toEqual(
      expect.objectContaining({
        editorPreferences: {
          vimEnabled: false,
          configText: '{\n  "tabSize": 2,\n  "wordWrap": "on",\n  "minimap": false\n}',
          richTextPasteEnabled: false,
          autoSuggestionsEnabled: false,
        },
      }),
    );
  });

  it('keeps recent files as a capped LRU list', () => {
    const files = Array.from({ length: 205 }, (_, index) => `/tmp/${index}.md`);
    const recentFiles = files.reduce<string[]>((recent, filePath) => addRecentFile(recent, filePath), []);

    expect(maxRecentFiles).toBe(200);
    expect(recentFiles).toHaveLength(maxRecentFiles);
    expect(recentFiles[0]).toBe('/tmp/204.md');
    expect(recentFiles).not.toContain('/tmp/0.md');
    expect(addRecentFile(recentFiles, '/tmp/20.md')[0]).toBe('/tmp/20.md');
  });

  it('deduplicates recent files by normalized path when moving entries to the front', () => {
    expect(addRecentFile([
      '/docs/remote image.md',
      '/docs/other.md',
      '/docs/REMOTE IMAGE.md',
      'file:///docs/remote%20image.md',
    ], '/docs/remote image.md')).toEqual([
      '/docs/remote image.md',
      '/docs/other.md',
    ]);
  });

  it('removes recent files by normalized path', () => {
    expect(removeRecentFile([
      '/docs/remote image.md',
      '/docs/other.md',
      'file:///docs/REMOTE%20IMAGE.md',
    ], 'file:///docs/remote%20image.md')).toEqual([
      '/docs/other.md',
    ]);
  });

  it('remembers customized encodings by normalized file path', () => {
    const encodings = rememberFileEncoding([
      { filePath: 'file:///docs/readme.md', encoding: 'utf8', customized: false, updatedAt: 1 },
      { filePath: '/docs/other.md', encoding: 'utf8', customized: false, updatedAt: 2 },
    ], '/DOCS/readme.md', 'gbk', true, 3);

    expect(encodings).toEqual([
      { filePath: '/DOCS/readme.md', encoding: 'gbk', customized: true, updatedAt: 3 },
      { filePath: '/docs/other.md', encoding: 'utf8', customized: false, updatedAt: 2 },
    ]);
    expect(findFileEncoding(encodings, 'file:///docs/readme.md')).toEqual(
      expect.objectContaining({ encoding: 'gbk', customized: true }),
    );
  });

  it('drops invalid persisted file encoding records', () => {
    expect(normalizeFileEncodings([
      { filePath: '/docs/readme.md', encoding: 'gb18030', customized: true, updatedAt: 2 },
      { filePath: '/docs/readme.md', encoding: 'gbk', customized: true, updatedAt: 3 },
      { filePath: '', encoding: 'gbk' },
      { filePath: '/docs/invalid.md', encoding: '' },
    ])).toEqual([
      { filePath: '/docs/readme.md', encoding: 'gb18030', customized: true, updatedAt: 2 },
    ]);
  });

  it('keeps file scroll positions as a capped LRU list', () => {
    const positions = Array.from({ length: 25 }, (_, index) => `/tmp/${index}.md`)
      .reduce<ReturnType<typeof addFileScrollPosition>>(
        (current, filePath, index) => addFileScrollPosition(current, filePath, index * 10, index),
        [],
      );

    expect(positions).toHaveLength(maxFileScrollPositions);
    expect(positions[0]).toMatchObject({ filePath: '/tmp/24.md', scrollTop: 240 });
    expect(positions).not.toEqual(expect.arrayContaining([expect.objectContaining({ filePath: '/tmp/0.md' })]));
    expect(addFileScrollPosition(positions, 'file:///tmp/20.md', 999)[0]).toMatchObject({
      filePath: '/tmp/20.md',
      scrollTop: 999,
    });
  });

  it('normalizes and finds file scroll positions by path', () => {
    const positions = normalizeFileScrollPositions([
      { filePath: 'file:///docs/remote%20image.md', scrollTop: 42, updatedAt: 1 },
      { filePath: '/docs/REMOTE IMAGE.md', scrollTop: 100, updatedAt: 2 },
      { filePath: '', scrollTop: 10, updatedAt: 3 },
    ]);

    expect(positions).toEqual([{ filePath: '/docs/remote image.md', scrollTop: 42, updatedAt: 1 }]);
    expect(findFileScrollPosition(positions, '/docs/REMOTE IMAGE.md')).toMatchObject({ scrollTop: 42 });
  });

  describe('bookmarkFileKey', () => {
    it('returns lowercase normalized file path for file-based bookmarks', () => {
      expect(bookmarkFileKey({ filePath: '/Docs/README.md', tabId: 'file:/Docs/README.md' }))
        .toBe('/docs/readme.md');
    });

    it('returns lowercase tabId for unsaved bookmarks', () => {
      expect(bookmarkFileKey({ filePath: null, tabId: 'draft:123' }))
        .toBe('draft:123');
    });

    it('normalizes file:// URIs', () => {
      expect(bookmarkFileKey({ filePath: 'file:///docs/note.md', tabId: 'tab1' }))
        .toBe('/docs/note.md');
    });

    it('normalizes backslashes to forward slashes', () => {
      expect(bookmarkFileKey({ filePath: 'C:\\docs\\note.md', tabId: 'tab1' }))
        .toBe('c:/docs/note.md');
    });
  });

  describe('bookmarkTargetKey', () => {
    it('combines file key with line and column', () => {
      const key = bookmarkTargetKey({
        filePath: '/docs/readme.md',
        tabId: 'file:/docs/readme.md',
        lineNumber: 10,
        column: 5,
      });
      expect(key).toBe('/docs/readme.md:10:5');
    });

    it('uses tabId for unsaved bookmarks', () => {
      const key = bookmarkTargetKey({
        filePath: null,
        tabId: 'draft:123',
        lineNumber: 1,
        column: 1,
      });
      expect(key).toBe('draft:123:1:1');
    });

    it('produces same key for case-different file paths', () => {
      const key1 = bookmarkTargetKey({ filePath: '/Docs/A.md', tabId: 't1', lineNumber: 5, column: 3 });
      const key2 = bookmarkTargetKey({ filePath: '/docs/a.md', tabId: 't2', lineNumber: 5, column: 3 });
      expect(key1).toBe(key2);
    });
  });
});
