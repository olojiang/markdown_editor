import {
  maxFileEncodings,
  maxFileScrollPositions,
  maxRecentFiles,
  tabIdForPath,
  type FileEncodingPreference,
  type FileScrollPosition,
  type MarkdownBookmark,
} from '../../../electron/session-schema';

type SessionFileReferences = Pick<MarkdownSession, 'bookmarks' | 'recentFiles' | 'fileEncodings' | 'fileScrollPositions'>;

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
  session: SessionFileReferences,
  oldPath: string,
  newPath: string,
  newName: string,
): SessionFileReferences {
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

export function recentFileKey(filePath: string): string {
  return normalizeRecentFilePath(filePath).toLocaleLowerCase();
}

import type { MarkdownSession } from '@/renderer/lib/session';
