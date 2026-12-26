import {
  defaultEditorPreferences,
  normalizeEditorPreferences,
  type EditorPreferences,
} from '@/renderer/lib/editorConfig';
import { normalizeTabGroups, type TabGroup } from '@/renderer/lib/tab-groups';
import {
  DEFAULT_VIEW_STATE,
  normalizeViewState,
  type LegacyViewFlags,
  type ViewMode,
  type ViewState,
} from '@/renderer/lib/view-mode';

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

export interface MarkdownSessionTab {
  id: string;
  filePath: string | null;
  name: string;
  scrollTop: number;
  editorScrollTop: number;
  previewScrollTop: number;
  tocScrollTop: number;
  cursorPosition: EditorCursorPosition;
  activeHeadingId: string;
  collapsedHeadingIds: string[];
  viewMode: ViewMode;
  previewFullscreen: boolean;
  editorWidth?: number;
  content?: string;
  lastSavedContent?: string;
  encoding?: string;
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

export interface MarkdownSession {
  filePath: string | null;
  tabs: MarkdownSessionTab[];
  tabGroups: TabGroup[];
  activeTabId: string | null;
  bookmarks: MarkdownBookmark[];
  bookmarkViewMode: BookmarkViewMode;
  recentFiles: string[];
  fileEncodings: FileEncodingPreference[];
  fileScrollPositions: FileScrollPosition[];
  scrollTop: number;
  tocWidth: number;
  editorWidth: number;
  viewMode: ViewMode;
  editorPreferences: EditorPreferences;
  theme: ThemeMode;
}

export function createDefaultSession(): MarkdownSession {
  return {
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
    viewMode: DEFAULT_VIEW_STATE.viewMode,
    editorPreferences: { ...defaultEditorPreferences },
    theme: 'light',
  };
}

function normalizeTheme(theme: unknown): ThemeMode {
  return theme === 'dark' || theme === 'eye' ? theme : 'light';
}

function normalizeBookmarkViewMode(viewMode: unknown): BookmarkViewMode {
  return viewMode === 'current' ? 'current' : 'all';
}

export function normalizeRecentFiles(recentFiles: unknown): string[] {
  if (!Array.isArray(recentFiles)) {
    return [];
  }

  const seen = new Set<string>();
  return recentFiles.flatMap((filePath): string[] => {
    if (typeof filePath !== 'string') {
      return [];
    }
    const normalized = normalizeRecentFilePath(filePath);
    const key = recentFileKey(normalized);
    if (!normalized || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [normalized];
  }).slice(0, maxRecentFiles);
}

export function addRecentFile(recentFiles: unknown, filePath: string): string[] {
  return normalizeRecentFiles([filePath, ...normalizeRecentFiles(recentFiles)]);
}

export function removeRecentFile(recentFiles: unknown, filePath: string): string[] {
  const removedKey = recentFileKey(filePath);
  return normalizeRecentFiles(recentFiles).filter((recent) => recentFileKey(recent) !== removedKey);
}

export function renameSessionFileReferences(
  session: Pick<MarkdownSession, 'bookmarks' | 'recentFiles' | 'fileEncodings' | 'fileScrollPositions'>,
  oldPath: string,
  newPath: string,
  newName: string,
): Pick<MarkdownSession, 'bookmarks' | 'recentFiles' | 'fileEncodings' | 'fileScrollPositions'> {
  const replacePath = (filePath: string): string => filePath === oldPath ? newPath : filePath;
  const nextTabId = tabIdForPath(newPath);

  return {
    recentFiles: normalizeRecentFiles(session.recentFiles.map(replacePath)),
    bookmarks: session.bookmarks.map((bookmark) => bookmark.filePath === oldPath
      ? {
        ...bookmark,
        tabId: bookmark.tabId === tabIdForPath(oldPath) ? nextTabId : bookmark.tabId,
        filePath: newPath,
        fileName: newName,
      }
      : bookmark),
    fileEncodings: normalizeFileEncodings(session.fileEncodings.map((preference) => ({
      ...preference,
      filePath: replacePath(preference.filePath),
    }))),
    fileScrollPositions: normalizeFileScrollPositions(session.fileScrollPositions.map((position) => ({
      ...position,
      filePath: replacePath(position.filePath),
    }))),
  };
}

export function normalizeFileScrollPositions(positions: unknown): FileScrollPosition[] {
  if (!Array.isArray(positions)) {
    return [];
  }

  const seen = new Set<string>();
  return positions.flatMap((position): FileScrollPosition[] => {
    if (!position || typeof position !== 'object') {
      return [];
    }
    const candidate = position as Partial<FileScrollPosition>;
    if (typeof candidate.filePath !== 'string') {
      return [];
    }
    const filePath = normalizeRecentFilePath(candidate.filePath);
    const key = recentFileKey(filePath);
    if (!filePath || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [{
      filePath,
      scrollTop: typeof candidate.scrollTop === 'number' ? Math.max(0, candidate.scrollTop) : 0,
      updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now(),
    }];
  }).slice(0, maxFileScrollPositions);
}

export function addFileScrollPosition(
  positions: unknown,
  filePath: string,
  scrollTop: number,
  updatedAt = Date.now(),
): FileScrollPosition[] {
  const normalizedFilePath = normalizeRecentFilePath(filePath);
  if (!normalizedFilePath) {
    return normalizeFileScrollPositions(positions);
  }

  return normalizeFileScrollPositions([
    {
      filePath: normalizedFilePath,
      scrollTop: Math.max(0, scrollTop),
      updatedAt,
    },
    ...normalizeFileScrollPositions(positions),
  ]);
}

export function findFileScrollPosition(positions: unknown, filePath: string): FileScrollPosition | null {
  const key = recentFileKey(filePath);
  return normalizeFileScrollPositions(positions).find((position) => recentFileKey(position.filePath) === key) ?? null;
}

export function normalizeFileEncodings(encodings: unknown): FileEncodingPreference[] {
  if (!Array.isArray(encodings)) {
    return [];
  }

  const seen = new Set<string>();
  return encodings.flatMap((encoding): FileEncodingPreference[] => {
    if (!encoding || typeof encoding !== 'object') {
      return [];
    }
    const candidate = encoding as Partial<FileEncodingPreference>;
    if (typeof candidate.filePath !== 'string' || typeof candidate.encoding !== 'string') {
      return [];
    }
    const filePath = normalizeRecentFilePath(candidate.filePath);
    const normalizedEncoding = candidate.encoding.trim().toLowerCase().replace(/_/g, '-');
    const key = recentFileKey(filePath);
    if (!filePath || !normalizedEncoding || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [{
      filePath,
      encoding: normalizedEncoding,
      customized: candidate.customized === true,
      updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now(),
    }];
  }).slice(0, maxFileEncodings);
}

export function rememberFileEncoding(
  encodings: unknown,
  filePath: string,
  encoding: string,
  customized: boolean,
  updatedAt = Date.now(),
): FileEncodingPreference[] {
  const normalizedFilePath = normalizeRecentFilePath(filePath);
  const normalizedEncoding = encoding.trim().toLowerCase().replace(/_/g, '-');
  if (!normalizedFilePath || !normalizedEncoding) {
    return normalizeFileEncodings(encodings);
  }

  return normalizeFileEncodings([
    {
      filePath: normalizedFilePath,
      encoding: normalizedEncoding,
      customized,
      updatedAt,
    },
    ...normalizeFileEncodings(encodings),
  ]);
}

export function findFileEncoding(encodings: unknown, filePath: string): FileEncodingPreference | null {
  const key = recentFileKey(filePath);
  return normalizeFileEncodings(encodings).find((encoding) => recentFileKey(encoding.filePath) === key) ?? null;
}

export function normalizeRecentFilePath(filePath: string): string {
  let normalized = filePath.trim();
  if (normalized.startsWith('file://')) {
    try {
      const url = new URL(normalized);
      normalized = decodeURIComponent(url.pathname);
      if (/^\/[A-Za-z]:\//.test(normalized)) {
        normalized = normalized.slice(1);
      }
    } catch {
      // Keep the original value when it is not a valid file URL.
    }
  }

  normalized = normalized.replace(/\\/g, '/');
  return normalized.length > 1 ? normalized.replace(/\/+$/g, '') : normalized;
}

function recentFileKey(filePath: string): string {
  return normalizeRecentFilePath(filePath).toLocaleLowerCase();
}

function normalizeScrollTop(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
}

function normalizeCursorPosition(value: unknown): EditorCursorPosition {
  if (!value || typeof value !== 'object') {
    return { lineNumber: 1, column: 1 };
  }
  const candidate = value as Partial<EditorCursorPosition>;
  return {
    lineNumber: typeof candidate.lineNumber === 'number' && Number.isFinite(candidate.lineNumber)
      ? Math.max(1, Math.floor(candidate.lineNumber))
      : 1,
    column: typeof candidate.column === 'number' && Number.isFinite(candidate.column)
      ? Math.max(1, Math.floor(candidate.column))
      : 1,
  };
}

function normalizeHeadingIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return Array.from(new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0)));
}

export function bookmarkFileKey(bookmark: Pick<MarkdownBookmark, 'filePath' | 'tabId'>): string {
  const target = bookmark.filePath ? normalizeRecentFilePath(bookmark.filePath) : bookmark.tabId;
  return target.toLocaleLowerCase();
}

export function bookmarkTargetKey(bookmark: Pick<MarkdownBookmark, 'column' | 'filePath' | 'lineNumber' | 'tabId'>): string {
  return `${bookmarkFileKey(bookmark)}:${bookmark.lineNumber}:${bookmark.column}`;
}

export function normalizeBookmarks(bookmarks: unknown): MarkdownBookmark[] {
  if (!Array.isArray(bookmarks)) {
    return [];
  }

  const seen = new Set<string>();
  return bookmarks.flatMap((bookmark): MarkdownBookmark[] => {
    if (!bookmark || typeof bookmark !== 'object') {
      return [];
    }
    const candidate = bookmark as Partial<MarkdownBookmark>;
    if (candidate.filePath !== null && typeof candidate.filePath !== 'string') {
      return [];
    }
    if (typeof candidate.tabId !== 'string' || candidate.tabId.trim() === '') {
      return [];
    }
    const lineNumber = Number.isFinite(candidate.lineNumber) ? Math.max(1, Math.floor(candidate.lineNumber ?? 1)) : 1;
    const column = Number.isFinite(candidate.column) ? Math.max(1, Math.floor(candidate.column ?? 1)) : 1;
    const filePath = typeof candidate.filePath === 'string' ? normalizeRecentFilePath(candidate.filePath) : null;
    const fileName = typeof candidate.fileName === 'string' && candidate.fileName.trim()
      ? candidate.fileName.trim()
      : filePath?.split(/[\\/]/).pop() ?? '未命名.md';
    const normalized: MarkdownBookmark = {
      id: typeof candidate.id === 'string' && candidate.id.trim()
        ? candidate.id
        : `bookmark:${candidate.tabId}:${lineNumber}:${column}`,
      tabId: candidate.tabId,
      filePath,
      fileName,
      lineNumber,
      column,
      excerpt: typeof candidate.excerpt === 'string' ? candidate.excerpt : '',
      createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
      updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now(),
    };
    const key = bookmarkTargetKey(normalized);
    if (seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [normalized];
  }).slice(0, maxBookmarks);
}

export function tabIdForPath(filePath: string): string {
  return `file:${filePath}`;
}

export function normalizeSessionTabs(
  tabs: unknown,
  defaults: Partial<ViewState> & LegacyViewFlags = {},
): MarkdownSessionTab[] {
  const fallbackView = normalizeViewState(defaults, {
    viewMode: DEFAULT_VIEW_STATE.viewMode,
    previewFullscreen: false,
  });
  if (!Array.isArray(tabs)) {
    return [];
  }

  const seen = new Set<string>();
  return tabs.flatMap((tab): MarkdownSessionTab[] => {
    if (!tab || typeof tab !== 'object') {
      return [];
    }
    const candidate = tab as Partial<MarkdownSessionTab>;
    if (candidate.filePath !== null && typeof candidate.filePath !== 'string') {
      return [];
    }
    const id = typeof candidate.id === 'string'
      ? candidate.id
      : candidate.filePath ? tabIdForPath(candidate.filePath) : `draft:${candidate.name ?? 'untitled'}`;
    if (seen.has(id)) {
      return [];
    }
    seen.add(id);
    const fallbackName = candidate.filePath?.split(/[\\/]/).pop() ?? '未命名.md';
    const scrollTop = normalizeScrollTop(candidate.scrollTop);
    const viewState = normalizeViewState(candidate, fallbackView);
    return [{
      id,
      filePath: candidate.filePath ?? null,
      name: typeof candidate.name === 'string' ? candidate.name : fallbackName,
      scrollTop,
      editorScrollTop: normalizeScrollTop(candidate.editorScrollTop, scrollTop),
      previewScrollTop: normalizeScrollTop(candidate.previewScrollTop, scrollTop),
      tocScrollTop: normalizeScrollTop(candidate.tocScrollTop),
      cursorPosition: normalizeCursorPosition(candidate.cursorPosition),
      activeHeadingId: typeof candidate.activeHeadingId === 'string' ? candidate.activeHeadingId : '',
      collapsedHeadingIds: normalizeHeadingIds(candidate.collapsedHeadingIds),
      viewMode: viewState.viewMode,
      previewFullscreen: viewState.previewFullscreen,
      editorWidth: typeof candidate.editorWidth === 'number' && Number.isFinite(candidate.editorWidth)
        ? Math.max(320, Math.min(1200, Math.floor(candidate.editorWidth)))
        : undefined,
      content: typeof candidate.content === 'string' ? candidate.content : undefined,
      lastSavedContent: typeof candidate.lastSavedContent === 'string' ? candidate.lastSavedContent : undefined,
      encoding: typeof candidate.encoding === 'string' ? candidate.encoding : undefined,
    }];
  });
}

export function normalizeSession(session: Partial<MarkdownSession> | null | undefined): MarkdownSession {
  const viewState = normalizeViewState(session);
  const tabs = normalizeSessionTabs(session?.tabs, { viewMode: viewState.viewMode });
  const activeTabId = typeof session?.activeTabId === 'string' && tabs.some((tab) => tab.id === session.activeTabId)
    ? session.activeTabId
    : tabs[0]?.id ?? null;
  const defaults = createDefaultSession();

  return {
    filePath: typeof session?.filePath === 'string' ? session.filePath : defaults.filePath,
    tabs,
    tabGroups: normalizeTabGroups(session?.tabGroups, tabs.map((tab) => tab.id)),
    activeTabId,
    bookmarks: normalizeBookmarks(session?.bookmarks),
    bookmarkViewMode: normalizeBookmarkViewMode(session?.bookmarkViewMode),
    recentFiles: normalizeRecentFiles(session?.recentFiles),
    fileEncodings: normalizeFileEncodings(session?.fileEncodings),
    fileScrollPositions: normalizeFileScrollPositions(session?.fileScrollPositions),
    scrollTop: typeof session?.scrollTop === 'number' ? session.scrollTop : defaults.scrollTop,
    tocWidth: Math.max(180, Math.min(520, typeof session?.tocWidth === 'number' ? session.tocWidth : defaults.tocWidth)),
    editorWidth: Math.max(320, Math.min(1200, typeof session?.editorWidth === 'number' ? session.editorWidth : defaults.editorWidth)),
    viewMode: viewState.viewMode,
    editorPreferences: normalizeEditorPreferences(session?.editorPreferences),
    theme: normalizeTheme(session?.theme),
  };
}

export function mergeSession(
  current: Partial<MarkdownSession>,
  patch: Partial<MarkdownSession>,
): MarkdownSession {
  const normalized = normalizeSession(current);
  const patchView = patch as Partial<MarkdownSession> & LegacyViewFlags;
  const hasViewPatch = patchView.viewMode !== undefined
    || patchView.editorVisible !== undefined
    || patchView.previewHidden !== undefined;
  const viewMode = hasViewPatch
    ? normalizeViewState(patchView, { viewMode: normalized.viewMode, previewFullscreen: false }).viewMode
    : normalized.viewMode;
  const tabs = patch.tabs === undefined
    ? normalized.tabs
    : normalizeSessionTabs(patch.tabs, { viewMode });
  const tabGroups = normalizeTabGroups(patch.tabGroups ?? normalized.tabGroups, tabs.map((tab) => tab.id));
  return {
    ...normalized,
    ...patch,
    viewMode,
    filePath: patch.filePath === undefined ? normalized.filePath : patch.filePath,
    tabs,
    tabGroups,
    activeTabId: patch.activeTabId === undefined ? normalized.activeTabId : patch.activeTabId,
    bookmarks: patch.bookmarks === undefined ? normalized.bookmarks : normalizeBookmarks(patch.bookmarks),
    bookmarkViewMode: patch.bookmarkViewMode === undefined
      ? normalized.bookmarkViewMode
      : normalizeBookmarkViewMode(patch.bookmarkViewMode),
    recentFiles: patch.recentFiles === undefined ? normalized.recentFiles : normalizeRecentFiles(patch.recentFiles),
    fileEncodings: patch.fileEncodings === undefined
      ? normalized.fileEncodings
      : normalizeFileEncodings(patch.fileEncodings),
    fileScrollPositions: patch.fileScrollPositions === undefined
      ? normalized.fileScrollPositions
      : normalizeFileScrollPositions(patch.fileScrollPositions),
    scrollTop: patch.scrollTop === undefined ? normalized.scrollTop : patch.scrollTop,
    editorPreferences: patch.editorPreferences === undefined
      ? normalized.editorPreferences
      : normalizeEditorPreferences(patch.editorPreferences),
  };
}
