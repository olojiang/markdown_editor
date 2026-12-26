export type ThemeMode = 'light' | 'dark' | 'eye';
export type BookmarkViewMode = 'all' | 'current';

export const maxRecentFiles = 200;
export const maxFileScrollPositions = 20;
export const maxFileEncodings = 100;
export const maxBookmarks = 500;

export interface MarkdownBookmark {
  id: string;
  tabId: string;
  filePath: string | null;
  fileName: string;
  lineNumber: number;
  column: number;
  excerpt: string;
  createdAt: number;
  updatedAt: number;
}

export interface EditorCursorPosition {
  lineNumber: number;
  column: number;
}

export interface FileScrollPosition {
  filePath: string;
  scrollTop: number;
  updatedAt: number;
}

export interface FileEncodingPreference {
  filePath: string;
  encoding: string;
  customized: boolean;
  updatedAt: number;
}

export function normalizeTheme(theme: unknown): ThemeMode {
  return theme === 'dark' || theme === 'eye' ? theme : 'light';
}

export function normalizeBookmarkViewMode(viewMode: unknown): BookmarkViewMode {
  return viewMode === 'current' ? 'current' : 'all';
}

export function normalizeScrollTop(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

export function tabIdForPath(filePath: string): string {
  return `file:${filePath}`;
}
