import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findExecutableOnPath } from '../electron/executable-path';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-editor-path-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  tempDirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
});

describe('findExecutableOnPath', () => {
  it('finds an executable file across PATH entries and returns null when missing', async () => {
    const emptyDir = makeTempDir();
    const binDir = makeTempDir();
    const rgPath = path.join(binDir, 'rg');
    fs.writeFileSync(rgPath, '#!/bin/sh\nexit 0\n', { mode: 0o755 });

    await expect(findExecutableOnPath('rg', { env: { PATH: `${emptyDir}:${binDir}` }, platform: 'darwin' }))
      .resolves.toBe(rgPath);
    await expect(findExecutableOnPath('missing-tool', { env: { PATH: emptyDir }, platform: 'darwin' }))
      .resolves.toBeNull();
    await expect(findExecutableOnPath('rg', { env: { PATH: '' }, platform: 'darwin' }))
      .resolves.toBeNull();
  });

  it('skips directories and non-executable files on POSIX platforms', async () => {
    const dirEntry = makeTempDir();
    fs.mkdirSync(path.join(dirEntry, 'rg'));
    await expect(findExecutableOnPath('rg', { env: { PATH: dirEntry }, platform: 'darwin' })).resolves.toBeNull();

    const nonExec = makeTempDir();
    const filePath = path.join(nonExec, 'rg');
    fs.writeFileSync(filePath, '#!/bin/sh\nexit 0\n', { mode: 0o644 });
    fs.chmodSync(filePath, 0o644);
    await expect(findExecutableOnPath('rg', { env: { PATH: nonExec }, platform: 'darwin' })).resolves.toBeNull();

    fs.chmodSync(filePath, 0o755);
    await expect(findExecutableOnPath('rg', { env: { PATH: nonExec }, platform: 'darwin' })).resolves.toBe(path.join(nonExec, 'rg'));
  });

  it('honors PATHEXT extensions on Windows', async () => {
    const binDir = makeTempDir();
    const exePath = path.join(binDir, 'rg.EXE');
    fs.writeFileSync(exePath, 'stub');

    await expect(findExecutableOnPath('rg', {
      env: { PATH: binDir, PATHEXT: '.COM;.EXE;.BAT' },
      platform: 'win32',
    })).resolves.toBe(exePath);
    await expect(findExecutableOnPath('rg', {
      env: { PATH: binDir, PATHEXT: '.CMD' },
      platform: 'win32',
    })).resolves.toBeNull();
  });
});
