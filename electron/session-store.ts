import { app } from 'electron';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { mainLog } from './logger';
import { persistedViewFields } from './session-view-fields';
import {
  normalizeBookmarkViewMode,
  normalizeTheme,
  tabIdForPath,
} from './session-schema';
import {
  createDefaultSession,
  logRecentFilesDiagnostics,
  normalizeBookmarks,
  normalizeFileEncodings,
  normalizeFileScrollPositions,
  normalizeRecentFilePath,
  normalizeRecentFiles,
  normalizeSessionTabs,
  type MarkdownSession,
} from './session-normalization';
import {
  appendOpenFilesHistorySync,
  missingOpenFilesFromHistory,
  recoverableSessionBackupIndex,
  rotateSessionBackupsSync,
  sessionBackupCount,
} from './session-storage';

export type { MarkdownSession, MarkdownSessionTab } from './session-normalization';

const legacySessionUserDataNames = ['markdown-editor'];
let sessionWriteQueue: Promise<void> = Promise.resolve();
let sessionWriteGeneration = 0;
let sessionSaveSequence = 0;

export function sessionFilePath(): string {
  return path.join(app.getPath('userData'), 'markdown-session.json');
}

export function recentFilesHistoryPath(): string {
  return path.join(app.getPath('userData'), 'recent-files-history.jsonl');
}

export function sessionShutdownMarkerPath(): string {
  return path.join(app.getPath('userData'), 'markdown-session-shutdown');
}

function normalizeParsedSession(parsed: Partial<MarkdownSession>): MarkdownSession {
  const filePath = typeof parsed.filePath === 'string' ? normalizeRecentFilePath(parsed.filePath) : null;
  const tabs = normalizeSessionTabs(parsed.tabs);
  const recentFiles = normalizeRecentFiles(parsed.recentFiles);
  const recoveredRecentFiles = recentFiles.length === 0 && filePath ? normalizeRecentFiles([filePath]) : recentFiles;
  logRecentFilesDiagnostics('read-session', parsed.recentFiles, recoveredRecentFiles);
  return {
    filePath,
    tabs,
    activeTabId: typeof parsed.activeTabId === 'string' && tabs.some((tab) => tab.id === parsed.activeTabId)
      ? parsed.activeTabId
      : tabs[0]?.id ?? null,
    bookmarks: normalizeBookmarks(parsed.bookmarks),
    bookmarkViewMode: normalizeBookmarkViewMode(parsed.bookmarkViewMode),
    recentFiles: recoveredRecentFiles,
    fileEncodings: normalizeFileEncodings(parsed.fileEncodings),
    fileScrollPositions: normalizeFileScrollPositions(parsed.fileScrollPositions),
    scrollTop: typeof parsed.scrollTop === 'number' ? parsed.scrollTop : 0,
    tocWidth: typeof parsed.tocWidth === 'number' ? parsed.tocWidth : 260,
    editorWidth: typeof parsed.editorWidth === 'number' ? parsed.editorWidth : 560,
    ...persistedViewFields(parsed),
    theme: normalizeTheme(parsed.theme),
  };
}

function sessionHasRestorableData(session: MarkdownSession): boolean {
  return Boolean(session.filePath)
    || session.tabs.length > 0
    || session.recentFiles.length > 0
    || session.bookmarks.length > 0
    || session.fileScrollPositions.length > 0;
}

function sessionCanUseLegacyFallback(session: MarkdownSession): boolean {
  return !sessionHasRestorableData(session) && session.scrollTop === 0;
}

async function readLegacySessionFallback(currentSession: MarkdownSession): Promise<MarkdownSession> {
  if (!sessionCanUseLegacyFallback(currentSession)) {
    return currentSession;
  }

  const currentSessionPath = sessionFilePath();
  for (const userDataName of legacySessionUserDataNames) {
    const legacySessionPath = path.join(app.getPath('appData'), userDataName, 'markdown-session.json');
    if (legacySessionPath === currentSessionPath) {
      continue;
    }
    try {
      const raw = await fs.readFile(legacySessionPath, 'utf8');
      const legacySession = normalizeParsedSession(JSON.parse(raw) as Partial<MarkdownSession>);
      if (!sessionHasRestorableData(legacySession)) {
        continue;
      }
      mainLog('session.legacy-fallback.loaded', {
        legacySessionPath,
        restoredFilePath: legacySession.filePath,
        tabCount: legacySession.tabs.length,
        recentFileCount: legacySession.recentFiles.length,
      });
      return legacySession;
    } catch {
      // Missing or invalid legacy sessions are expected on fresh installs.
    }
  }

  return currentSession;
}

export async function readSession(): Promise<MarkdownSession> {
  let session: MarkdownSession;
  let primarySessionIsValid = true;
  try {
    const raw = await fs.readFile(sessionFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<MarkdownSession>;
    session = normalizeParsedSession(parsed);
  } catch {
    primarySessionIsValid = false;
    session = createDefaultSession();
  }

  if (!primarySessionIsValid) {
    const backups = await Promise.all(Array.from({ length: sessionBackupCount }, async (_, index) => {
      const backupPath = `${sessionFilePath()}.bak.${index + 1}`;
      try {
        const parsed = JSON.parse(await fs.readFile(backupPath, 'utf8')) as Partial<MarkdownSession>;
        return normalizeParsedSession(parsed);
      } catch {
        return null;
      }
    }));
    const backupIndex = recoverableSessionBackupIndex(
      false,
      backups.map((backup) => backup !== null),
    );
    if (backupIndex !== null && backups[backupIndex]) {
      session = backups[backupIndex]!;
      mainLog('session.crash-recovery.restored', {
        backupIndex: backupIndex + 1,
        tabCount: session.tabs.length,
      });
    }
  }

  session = await readLegacySessionFallback(session);
  session = recoverMissingOpenFilesFromHistory(session);
  mainLog('session.read.completed', {
    sessionPath: sessionFilePath(),
    primarySessionIsValid,
    tabCount: session.tabs.length,
    openFiles: openFilePathsForHistory(session),
    activeTabId: session.activeTabId,
  });
  return session;
}

function recoverMissingOpenFilesFromHistory(session: MarkdownSession): MarkdownSession {
  const missingPaths = missingOpenFilesFromHistory(recentFilesHistoryPath(), openFilePathsForHistory(session));
  if (missingPaths.length === 0) return session;
  const recoveredTabs = missingPaths.map((filePath) => ({
    id: tabIdForPath(filePath),
    filePath,
    name: path.basename(filePath),
    scrollTop: 0,
    editorScrollTop: 0,
    previewScrollTop: 0,
    tocScrollTop: 0,
  }));
  const tabs = normalizeSessionTabs([...session.tabs, ...recoveredTabs]);
  mainLog('session.open-files-history.recovered', {
    restoredTabCount: recoveredTabs.length,
    restoredFilePaths: missingPaths,
  });
  return {
    ...session,
    tabs,
    recentFiles: normalizeRecentFiles([...missingPaths, ...session.recentFiles]),
    activeTabId: session.activeTabId ?? tabs[0]?.id ?? null,
  };
}

export async function saveSession(session: MarkdownSession): Promise<void> {
  const requestId = ++sessionSaveSequence;
  const generation = sessionWriteGeneration;
  const write = sessionWriteQueue.then(
    () => writeSessionSnapshot(session, requestId, generation),
    () => writeSessionSnapshot(session, requestId, generation),
  );
  sessionWriteQueue = write.catch(() => undefined);
  await write;
  appendOpenFilesHistorySync(recentFilesHistoryPath(), openFilePathsForHistory(session));
}

export function saveSessionSync(session: MarkdownSession): void {
  sessionWriteGeneration += 1;
  writeSessionSnapshotSync(session, ++sessionSaveSequence, 'save-session-sync');
  appendOpenFilesHistorySync(recentFilesHistoryPath(), openFilePathsForHistory(session));
}

export function openFilePathsForHistory(session: MarkdownSession): string[] {
  return [...new Set(session.tabs
    .map((tab) => typeof tab.filePath === 'string' ? normalizeRecentFilePath(tab.filePath) : null)
    .filter((filePath): filePath is string => Boolean(filePath)))];
}

function sessionForPersistence(session: MarkdownSession): { normalized: MarkdownSession; recentFiles: string[] } {
  const normalizedRecentFiles = normalizeRecentFiles(session.recentFiles);
  const fallbackRecentFiles = [
    session.filePath,
    ...(Array.isArray(session.tabs) ? session.tabs.map((tab) => tab.filePath) : []),
  ].filter((filePath): filePath is string => typeof filePath === 'string');
  const recentFiles = normalizedRecentFiles.length > 0
    ? normalizedRecentFiles
    : normalizeRecentFiles(fallbackRecentFiles);
  const bookmarks = normalizeBookmarks(session.bookmarks);
  const fileEncodings = normalizeFileEncodings(session.fileEncodings);
  const fileScrollPositions = normalizeFileScrollPositions(session.fileScrollPositions);
  return {
    normalized: {
      ...session,
      bookmarks,
      bookmarkViewMode: normalizeBookmarkViewMode(session.bookmarkViewMode),
      recentFiles,
      fileEncodings,
      fileScrollPositions,
    },
    recentFiles,
  };
}

function sessionSnapshotText(session: MarkdownSession): { openFiles: string[]; recentFiles: string[]; tabCount: number; text: string } {
  const { normalized, recentFiles } = sessionForPersistence(session);
  logRecentFilesDiagnostics('save-session', session.recentFiles, recentFiles);
  return {
    recentFiles,
    tabCount: normalized.tabs.length,
    openFiles: openFilePathsForHistory(normalized),
    text: JSON.stringify(normalized, null, 2),
  };
}

function sessionSaveLogPayload(
  source: string,
  requestId: number,
  tabCount: number,
  openFiles: string[],
  recentFiles: string[],
  backupPaths: string[],
): Record<string, unknown> {
  return {
    source,
    requestId,
    tabCount,
    openFiles,
    recentFileCount: recentFiles.length,
    recentFiles,
    sessionPath: sessionFilePath(),
    backupPaths,
  };
}

async function writeSessionSnapshot(
  session: MarkdownSession,
  requestId: number,
  generation: number,
): Promise<void> {
  const targetPath = sessionFilePath();
  const tempPath = `${targetPath}.tmp.${process.pid}.${requestId}`;
  const { openFiles, recentFiles, tabCount, text } = sessionSnapshotText(session);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  mainLog('session.save.started', sessionSaveLogPayload('save-session', requestId, tabCount, openFiles, recentFiles, []));
  await fs.writeFile(tempPath, text, 'utf8');

  if (generation !== sessionWriteGeneration) {
    await fs.rm(tempPath, { force: true });
    mainLog('session.save.skipped-stale', {
      requestId,
      requestedGeneration: generation,
      currentGeneration: sessionWriteGeneration,
    });
    return;
  }

  try {
    const backupPaths = rotateSessionBackupsSync(targetPath, sessionBackupCount);
    fsSync.renameSync(tempPath, targetPath);
    mainLog('session.save.committed', sessionSaveLogPayload('save-session', requestId, tabCount, openFiles, recentFiles, backupPaths));
  } catch (error) {
    await fs.rm(tempPath, { force: true });
    mainLog('session.save.failed', {
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}

function writeSessionSnapshotSync(session: MarkdownSession, requestId: number, source: string): void {
  const targetPath = sessionFilePath();
  const tempPath = `${targetPath}.tmp.${process.pid}.${requestId}`;
  const { openFiles, recentFiles, tabCount, text } = sessionSnapshotText(session);
  fsSync.mkdirSync(path.dirname(targetPath), { recursive: true });
  mainLog('session.save.started', sessionSaveLogPayload(source, requestId, tabCount, openFiles, recentFiles, []));
  fsSync.writeFileSync(tempPath, text, 'utf8');
  try {
    const backupPaths = rotateSessionBackupsSync(targetPath, sessionBackupCount);
    fsSync.renameSync(tempPath, targetPath);
    mainLog('session.save.committed', sessionSaveLogPayload(source, requestId, tabCount, openFiles, recentFiles, backupPaths));
  } catch (error) {
    try {
      fsSync.unlinkSync(tempPath);
    } catch {
      // Preserve the original save error.
    }
    throw error;
  }
}

