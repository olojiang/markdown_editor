import { describe, expect, it } from 'vitest';
import {
  maxBookmarks,
  maxFileEncodings,
  maxFileScrollPositions,
  maxRecentFiles,
  normalizeBookmarkViewMode,
  normalizeScrollTop,
  normalizeTheme,
  tabIdForPath,
} from '../electron/session-schema';

describe('shared session schema helpers', () => {
  it('keeps persisted list limits in one shared place', () => {
    expect(maxRecentFiles).toBe(200);
    expect(maxFileScrollPositions).toBe(20);
    expect(maxFileEncodings).toBe(100);
    expect(maxBookmarks).toBe(500);
  });

  it('normalizes theme and bookmark view modes', () => {
    expect(normalizeTheme('dark')).toBe('dark');
    expect(normalizeTheme('eye')).toBe('eye');
    expect(normalizeTheme('unknown')).toBe('light');
    expect(normalizeBookmarkViewMode('current')).toBe('current');
    expect(normalizeBookmarkViewMode('other')).toBe('all');
  });

  it('normalizes scroll offsets and derives stable tab ids', () => {
    expect(normalizeScrollTop(42)).toBe(42);
    expect(normalizeScrollTop(-5)).toBe(0);
    expect(normalizeScrollTop(Number.NaN, 7)).toBe(7);
    expect(normalizeScrollTop('12', 3)).toBe(3);
    expect(tabIdForPath('/docs/readme.md')).toBe('file:/docs/readme.md');
  });
});
