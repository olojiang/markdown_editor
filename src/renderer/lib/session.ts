import {
  defaultEditorPreferences,
  normalizeEditorPreferences,
  type EditorPreferences,
} from '@/renderer/lib/editorConfig';
import { normalizeTabGroups, type TabGroup } from '@/renderer/lib/tab-groups';
import {
  maxBookmarks,
  maxFileEncodings,
  maxFileScrollPositions,
  maxRecentFiles,
  normalizeBookmarkViewMode,
  normalizeScrollTop,
  normalizeTheme,
  tabIdForPath,
  type BookmarkViewMode,
  type EditorCursorPosition,
  type FileEncodingPreference,
  type FileScrollPosition,
  type MarkdownBookmark,
  type ThemeMode,
} from '../../../electron/session-schema';

export type {
  BookmarkViewMode,
  EditorCursorPosition,
  FileEncodingPreference,
  FileScrollPosition,
  MarkdownBookmark,
  ThemeMode,
};
export {
  maxBookmarks,
  maxFileEncodings,
  maxFileScrollPositions,
  maxRecentFiles,
  tabIdForPath,
};

import {
  addFileScrollPosition,
  addRecentFile,
  findFileEncoding,
  findFileScrollPosition,
  normalizeFileEncodings,
  normalizeFileScrollPositions,
  normalizeRecentFilePath,
  normalizeRecentFiles,
  rememberFileEncoding,
  removeRecentFile,
  renameSessionFileReferences,
} from '@/renderer/lib/session-files';
import {
  bookmarkFileKey,
  bookmarkTargetKey,
  normalizeBookmarks,
} from '@/renderer/lib/session-bookmarks';

export {
  addFileScrollPosition,
  addRecentFile,
  bookmarkFileKey,
  bookmarkTargetKey,
  findFileEncoding,
  findFileScrollPosition,
  normalizeBookmarks,
  normalizeFileEncodings,
  normalizeFileScrollPositions,
  normalizeRecentFilePath,
  normalizeRecentFiles,
  rememberFileEncoding,
  removeRecentFile,
  renameSessionFileReferences,
};
import {
  DEFAULT_VIEW_STATE,
  normalizeViewState,
  type LegacyViewFlags,
  type ViewMode,
  type ViewState,
} from '@/renderer/lib/view-mode';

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
