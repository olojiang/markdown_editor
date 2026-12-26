import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mainLog } from './logger';
import { persistedViewFields, type SessionViewFields } from './session-view-fields';
import {
  maxBookmarks,
  maxFileEncodings,
  maxFileScrollPositions,
  maxRecentFiles,
  normalizeScrollTop,
  tabIdForPath,
  type BookmarkViewMode,
  type MarkdownBookmark,
  type ThemeMode,
} from './session-schema';
import { normalizeTextEncoding, type TextEncoding } from './text-encoding';

let lastRecentFilesMainDiagnosticSignature = '';


export interface MarkdownSessionTab extends SessionViewFields {
  id: string;
  filePath: string | null;
  name: string;
  scrollTop: number;
  editorScrollTop: number;
  previewScrollTop: number;
  tocScrollTop: number;
  content?: string;
  lastSavedContent?: string;
  encoding?: TextEncoding;
}

export interface MarkdownSession extends SessionViewFields {
  filePath: string | null;
  tabs: MarkdownSessionTab[];
  activeTabId: string | null;
  bookmarks: MarkdownBookmark[];
  bookmarkViewMode: BookmarkViewMode;
  recentFiles: string[];
  fileEncodings: FileEncodingPreference[];
  fileScrollPositions: FileScrollPosition[];
  scrollTop: number;
  tocWidth: number;
  editorWidth: number;
  theme: ThemeMode;
}

export interface FileScrollPosition {
  filePath: string;
  scrollTop: number;
  updatedAt: number;
}

export interface FileEncodingPreference {
  filePath: string;
  encoding: TextEncoding;
  customized: boolean;
  updatedAt: number;
}

export function createDefaultSession(): MarkdownSession {
  return {
    filePath: null,
    tabs: [],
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
    theme: 'light',
  };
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
    const key = recentFileKey(filePath);
    if (!filePath || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return [{
      filePath,
      encoding: normalizeTextEncoding(candidate.encoding),
      customized: candidate.customized === true,
      updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : Date.now(),
    }];
  }).slice(0, maxFileEncodings);
}

function recentFileKey(filePath: string): string {
  return normalizeRecentFilePath(filePath).toLocaleLowerCase();
}

function bookmarkTargetKey(bookmark: Pick<MarkdownBookmark, 'column' | 'filePath' | 'lineNumber' | 'tabId'>): string {
  const target = bookmark.filePath ? normalizeRecentFilePath(bookmark.filePath) : bookmark.tabId;
  return `${target.toLocaleLowerCase()}:${bookmark.lineNumber}:${bookmark.column}`;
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
      : filePath ? path.basename(filePath) : '未命名.md';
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

export function normalizeRecentFilePath(filePath: string): string {
  let normalized = filePath.trim();
  if (!normalized) {
    return '';
  }
  if (normalized.startsWith('file://')) {
    try {
      normalized = fileURLToPath(normalized);
    } catch {
      // Keep the original value when it is not a valid file URL.
    }
  }

  return path.resolve(normalized);
}

function recentFileDuplicateBasenameGroups(recentFiles: string[]): { name: string; paths: string[] }[] {
  const groups = new Map<string, { name: string; paths: string[] }>();
  recentFiles.forEach((filePath) => {
    const name = path.basename(filePath);
    const key = name.toLocaleLowerCase();
    const group = groups.get(key) ?? { name, paths: [] };
    group.paths.push(filePath);
    groups.set(key, group);
  });
  return Array.from(groups.values()).filter((group) => group.paths.length > 1);
}

export function logRecentFilesDiagnostics(source: string, originalRecentFiles: unknown, normalizedRecentFiles: string[]): void {
  const originalStringRecentFiles = Array.isArray(originalRecentFiles)
    ? originalRecentFiles.filter((filePath): filePath is string => typeof filePath === 'string')
    : [];
  const duplicateBasenameGroups = recentFileDuplicateBasenameGroups(normalizedRecentFiles);
  const normalizedChanged = JSON.stringify(originalStringRecentFiles) !== JSON.stringify(normalizedRecentFiles);
  if (!normalizedChanged && duplicateBasenameGroups.length === 0) {
    lastRecentFilesMainDiagnosticSignature = '';
    return;
  }

  const signature = JSON.stringify({ originalStringRecentFiles, normalizedRecentFiles, duplicateBasenameGroups });
  if (signature === lastRecentFilesMainDiagnosticSignature) {
    return;
  }
  lastRecentFilesMainDiagnosticSignature = signature;
  mainLog('recent-files.diagnostics', {
    source,
    originalCount: Array.isArray(originalRecentFiles) ? originalRecentFiles.length : 0,
    originalStringCount: originalStringRecentFiles.length,
    normalizedCount: normalizedRecentFiles.length,
    normalizedChanged,
    duplicateBasenameGroups,
  });
}

export function normalizeSessionTabs(tabs: unknown): MarkdownSession['tabs'] {
  if (!Array.isArray(tabs)) {
    return [];
  }

  const seen = new Set<string>();
  return tabs.flatMap((tab): MarkdownSession['tabs'] => {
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
    const fallbackName = candidate.filePath ? path.basename(candidate.filePath) : '未命名.md';
    const scrollTop = normalizeScrollTop(candidate.scrollTop);
    return [{
      ...persistedViewFields(candidate),
      id,
      filePath: candidate.filePath ?? null,
      name: typeof candidate.name === 'string' ? candidate.name : fallbackName,
      scrollTop,
      editorScrollTop: normalizeScrollTop(candidate.editorScrollTop, scrollTop),
      previewScrollTop: normalizeScrollTop(candidate.previewScrollTop, scrollTop),
      tocScrollTop: normalizeScrollTop(candidate.tocScrollTop),
      content: typeof candidate.content === 'string' ? candidate.content : undefined,
      lastSavedContent: typeof candidate.lastSavedContent === 'string' ? candidate.lastSavedContent : undefined,
      encoding: normalizeTextEncoding(candidate.encoding),
    }];
  });
}

