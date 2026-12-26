import { describe, expect, it } from 'vitest';
import {
  buildRecentFileOptions,
  recentFileDirectory,
  recentFileDuplicateBasenameGroups,
  recentFileName,
  recentFileParentName,
} from '@/renderer/lib/recent-files';

describe('recent file helpers', () => {
  it('extracts names, directories, and parent names across path styles', () => {
    expect(recentFileName('/Users/demo/notes/todo.md')).toBe('todo.md');
    expect(recentFileDirectory('/Users/demo/notes/todo.md')).toBe('/Users/demo/notes');
    expect(recentFileParentName('/Users/demo/notes/todo.md')).toBe('notes');
    expect(recentFileDirectory('C:\\notes\\todo.md')).toBe('C:/notes');
    expect(recentFileParentName('C:\\notes\\todo.md')).toBe('notes');
    expect(recentFileDirectory('/')).toBe('/');
    expect(recentFileParentName('todo.md')).toBe('.');
  });

  it('labels duplicate basenames with their parent directory', () => {
    const options = buildRecentFileOptions([
      '/work/a/readme.md',
      '/work/b/readme.md',
      '/work/unique.md',
    ]);

    expect(options.map((option) => option.label)).toEqual([
      'readme.md (a)',
      'readme.md (b)',
      'unique.md',
    ]);
  });

  it('groups duplicate basenames case-insensitively', () => {
    const groups = recentFileDuplicateBasenameGroups([
      '/one/Notes.md',
      '/two/notes.md',
      '/two/unique.md',
    ]);

    expect(groups).toEqual([
      { name: 'Notes.md', paths: ['/one/Notes.md', '/two/notes.md'] },
    ]);
  });

  it('falls back to the full directory when parent names collide', () => {
    const options = buildRecentFileOptions([
      '/one/notes/readme.md',
      '/two/notes/readme.md',
    ]);

    expect(options.map((option) => option.label)).toEqual([
      'readme.md (/one/notes)',
      'readme.md (/two/notes)',
    ]);
  });
});
