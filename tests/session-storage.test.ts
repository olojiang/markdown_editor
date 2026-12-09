import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  recoverableSessionBackupIndex,
  rotateSessionBackupsSync,
  sessionBackupPath,
  sessionShutdownWasCleanSync,
  writeSessionShutdownStatusSync,
  appendOpenFilesHistorySync,
  missingOpenFilesFromHistory,
} from '../electron/session-storage';

const temporaryDirectories: string[] = [];

afterEach(() => {
  temporaryDirectories.splice(0).forEach((directory) => {
    fs.rmSync(directory, { recursive: true, force: true });
  });
});

describe('session storage', () => {
  it('records changed open-file snapshots only and rotates old rows at 1000 lines', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-editor-history-'));
    temporaryDirectories.push(directory);
    const historyPath = path.join(directory, 'recent-files-history.jsonl');
    expect(appendOpenFilesHistorySync(historyPath, ['a.md'], 1, 7)).toBe(true);
    expect(appendOpenFilesHistorySync(historyPath, ['a.md'], 2, 7)).toBe(false);
    expect(appendOpenFilesHistorySync(historyPath, ['a.md', 'b.md'], 3, 7)).toBe(true);
    expect(fs.readFileSync(historyPath, 'utf8').trim().split('\n').map((line) => JSON.parse(line))).toEqual([
      { changedAt: 1, processId: 7, openFiles: ['a.md'] },
      { changedAt: 3, processId: 7, openFiles: ['a.md', 'b.md'] },
    ]);
    fs.writeFileSync(historyPath, `${'{"changedAt":0,"recentFiles":[]}\n'.repeat(1000)}`);
    expect(appendOpenFilesHistorySync(historyPath, ['c.md'], 4, 7)).toBe(true);
    const lines = fs.readFileSync(historyPath, 'utf8').trim().split('\n');
    expect(lines).toHaveLength(501);
    expect(JSON.parse(lines.at(-1)!)).toEqual({ changedAt: 4, processId: 7, openFiles: ['c.md'] });
  });

  it('recovers missing startup tabs from the newest valid open-file snapshot', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-editor-history-'));
    temporaryDirectories.push(directory);
    const historyPath = path.join(directory, 'recent-files-history.jsonl');
    fs.writeFileSync(historyPath, [
      JSON.stringify({ changedAt: 1, recentFiles: ['/old.md', '/recent.md'] }),
      JSON.stringify({ changedAt: 2, openFiles: ['/a.md', '/b.md', '/a.md'] }),
      '{invalid row',
    ].join('\n'));
    expect(missingOpenFilesFromHistory(historyPath, ['/a.md'])).toEqual(['/b.md']);
    expect(missingOpenFilesFromHistory(historyPath, ['/a.md', '/b.md'])).toEqual([]);
  });

  it('uses the previous tab set when a new process immediately shrinks the saved set', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-editor-history-'));
    temporaryDirectories.push(directory);
    const historyPath = path.join(directory, 'recent-files-history.jsonl');
    fs.writeFileSync(historyPath, [
      JSON.stringify({ changedAt: 1000, processId: 10, openFiles: ['/a.md', '/b.md'] }),
      JSON.stringify({ changedAt: 2000, processId: 11, openFiles: ['/b.md'] }),
    ].join('\n'));

    expect(missingOpenFilesFromHistory(historyPath, ['/b.md'])).toEqual(['/a.md']);
    fs.writeFileSync(historyPath, [
      JSON.stringify({ changedAt: 1000, processId: 10, openFiles: ['/a.md', '/b.md'] }),
      JSON.stringify({ changedAt: 2000, processId: 10, openFiles: ['/b.md'] }),
    ].join('\n'));
    expect(missingOpenFilesFromHistory(historyPath, ['/b.md'])).toEqual([]);
  });
  it('recovers the newest valid backup only when the primary session is invalid', () => {
    expect(recoverableSessionBackupIndex(false, [false, true, true])).toBe(1);
    expect(recoverableSessionBackupIndex(false, [true, true, false])).toBe(0);
  });

  it('does not replace a valid primary with an older session that happens to have more tabs', () => {
    expect(recoverableSessionBackupIndex(true, [true, true])).toBeNull();
    expect(recoverableSessionBackupIndex(false, [false, false])).toBeNull();
  });

  it('records whether the previous application shutdown completed cleanly', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-editor-session-'));
    temporaryDirectories.push(directory);
    const markerPath = path.join(directory, 'clean-shutdown');

    expect(sessionShutdownWasCleanSync(markerPath)).toBeNull();
    writeSessionShutdownStatusSync(markerPath, false);
    expect(sessionShutdownWasCleanSync(markerPath)).toBe(false);
    writeSessionShutdownStatusSync(markerPath, true);
    expect(sessionShutdownWasCleanSync(markerPath)).toBe(true);
  });

  it('retains the previous three session versions in newest-first order', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-editor-session-'));
    temporaryDirectories.push(directory);
    const sessionPath = path.join(directory, 'markdown-session.json');

    for (let version = 1; version <= 5; version += 1) {
      if (version > 1) {
        rotateSessionBackupsSync(sessionPath);
      }
      fs.writeFileSync(sessionPath, `version-${version}`, 'utf8');
    }

    rotateSessionBackupsSync(sessionPath);

    expect(fs.readFileSync(sessionBackupPath(sessionPath, 1), 'utf8')).toBe('version-5');
    expect(fs.readFileSync(sessionBackupPath(sessionPath, 2), 'utf8')).toBe('version-4');
    expect(fs.readFileSync(sessionBackupPath(sessionPath, 3), 'utf8')).toBe('version-3');
  });
});
