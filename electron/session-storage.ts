import fs from 'node:fs';
import path from 'node:path';

export const sessionBackupCount = 3;
export const recentFilesHistoryMaxLines = 1000;

export function missingOpenFilesFromHistory(historyPath: string, openFiles: string[]): string[] {
  try {
    const lines = fs.readFileSync(historyPath, 'utf8').split('\n').filter(Boolean);
    const current = new Set(openFiles);
    for (const line of lines.reverse()) {
      try {
        const snapshot = JSON.parse(line) as { openFiles?: unknown };
        if (!Array.isArray(snapshot.openFiles)
          || !snapshot.openFiles.every((filePath) => typeof filePath === 'string')) continue;
        return [...new Set(snapshot.openFiles as string[])].filter((filePath) => !current.has(filePath));
      } catch {
        // Ignore malformed rows and continue to the newest valid open-file snapshot.
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return [];
}

export function appendOpenFilesHistorySync(historyPath: string, openFiles: string[], changedAt = Date.now()): boolean {
  let lines: string[] = [];
  try {
    const content = fs.readFileSync(historyPath, 'utf8');
    lines = content.split('\n').filter(Boolean);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const previous = lines.at(-1);
  if (previous) {
    try {
      const lastSnapshot = JSON.parse(previous) as { openFiles?: unknown };
      if (Array.isArray(lastSnapshot.openFiles)
        && JSON.stringify(lastSnapshot.openFiles) === JSON.stringify(openFiles)) return false;
    } catch {
      // Keep malformed or legacy records and start a new-format snapshot.
    }
  }
  fs.mkdirSync(path.dirname(historyPath), { recursive: true });
  if (lines.length >= recentFilesHistoryMaxLines) {
    lines = lines.slice(-Math.floor(recentFilesHistoryMaxLines / 2));
    fs.writeFileSync(historyPath, `${lines.join('\n')}\n`, 'utf8');
  }
  fs.appendFileSync(historyPath, `${JSON.stringify({ changedAt, openFiles })}\n`, 'utf8');
  return true;
}

export function recoverableSessionBackupIndex(
  primarySessionIsValid: boolean,
  backupIsValid: boolean[],
): number | null {
  if (primarySessionIsValid) {
    return null;
  }
  const index = backupIsValid.indexOf(true);
  return index === -1 ? null : index;
}

export function sessionShutdownWasCleanSync(markerPath: string): boolean | null {
  try {
    const status = fs.readFileSync(markerPath, 'utf8');
    return status === 'clean' ? true : status === 'unclean' ? false : null;
  } catch {
    return null;
  }
}

export function writeSessionShutdownStatusSync(markerPath: string, clean: boolean): void {
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  const temporaryPath = `${markerPath}.tmp`;
  fs.writeFileSync(temporaryPath, clean ? 'clean' : 'unclean', 'utf8');
  try {
    fs.renameSync(temporaryPath, markerPath);
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });
    throw error;
  }
}

export function sessionBackupPath(sessionPath: string, index: number): string {
  return `${sessionPath}.bak.${index}`;
}

function removeIfExists(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
  }
}

export function rotateSessionBackupsSync(sessionPath: string, backupCount = sessionBackupCount): string[] {
  const backupPaths = Array.from({ length: backupCount }, (_, index) => sessionBackupPath(sessionPath, index + 1));

  for (let index = backupCount; index >= 1; index -= 1) {
    const targetPath = sessionBackupPath(sessionPath, index);
    const sourcePath = index === 1 ? sessionPath : sessionBackupPath(sessionPath, index - 1);
    removeIfExists(targetPath);
    try {
      fs.copyFileSync(sourcePath, targetPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }

  return backupPaths.filter((filePath) => fs.existsSync(filePath));
}
