import { describe, expect, it, vi } from 'vitest';
import {
  createShellTokenReader,
  parsePfSessionTokenOutput,
} from '../electron/shell-token';

const startMarker = '__MARKDOWN_EDITOR_PF_SESSION_TOKEN_START__';
const endMarker = '__MARKDOWN_EDITOR_PF_SESSION_TOKEN_END__';

function tokenOutput(token: string): string {
  return `some shell banner\n${startMarker}${token}${endMarker}\n`;
}

describe('parsePfSessionTokenOutput', () => {
  it('extracts and trims the marked token from shell output', () => {
    expect(parsePfSessionTokenOutput(tokenOutput('  secret-token \n'))).toBe('secret-token');
  });

  it('returns null when markers are missing or the token is empty', () => {
    expect(parsePfSessionTokenOutput('plain output')).toBeNull();
    expect(parsePfSessionTokenOutput(tokenOutput('   '))).toBeNull();
  });
});

describe('createShellTokenReader', () => {
  it('uses PF_SESSION_TOKEN from the environment before spawning a shell', async () => {
    const exec = vi.fn();
    const reader = createShellTokenReader({ env: { PF_SESSION_TOKEN: '  env-token  ' }, exec });

    await expect(reader.resolveToken()).resolves.toBe('env-token');
    expect(exec).not.toHaveBeenCalled();
  });

  it('reads from the shell asynchronously and caches the resolved token', async () => {
    const exec = vi.fn(async () => tokenOutput('shell-token'));
    const reader = createShellTokenReader({ env: { SHELL: '/bin/bash' }, exec });

    await expect(reader.resolveToken()).resolves.toBe('shell-token');
    await expect(reader.resolveToken()).resolves.toBe('shell-token');
    await expect(reader.readFromShell()).resolves.toBe('shell-token');

    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec).toHaveBeenCalledWith(
      '/bin/bash',
      ['-ic', expect.stringContaining(startMarker)],
      expect.objectContaining({ timeout: 3000 }),
    );
  });

  it('deduplicates concurrent shell lookups', async () => {
    let release: (value: string) => void = () => {};
    const exec = vi.fn(() => new Promise<string>((resolve) => {
      release = resolve;
    }));
    const reader = createShellTokenReader({ env: { SHELL: '/bin/zsh' }, exec });

    const first = reader.readFromShell();
    const second = reader.readFromShell();
    release(tokenOutput('shared-token'));

    await expect(Promise.all([first, second])).resolves.toEqual(['shared-token', 'shared-token']);
    expect(exec).toHaveBeenCalledTimes(1);
  });

  it('falls back to subsequent shells when the first one fails or has no token', async () => {
    const exec = vi.fn(async (shell: string) => {
      if (shell === '/bin/fish') {
        throw new Error('shell failure');
      }
      if (shell === '/bin/bash') {
        return 'no markers here';
      }
      return tokenOutput('fallback-token');
    });
    const reader = createShellTokenReader({ env: { SHELL: '/bin/fish' }, exec });

    await expect(reader.readFromShell()).resolves.toBe('fallback-token');
    expect(exec.mock.calls.map(([shell]) => shell)).toEqual(['/bin/fish', '/bin/zsh']);
  });

  it('returns null and caches failures when no shell provides a token', async () => {
    const exec = vi.fn(async () => {
      throw new Error('missing shell');
    });
    const reader = createShellTokenReader({ env: { SHELL: '/bin/bash' }, exec });

    await expect(reader.resolveToken()).resolves.toBeNull();
    await expect(reader.resolveToken()).resolves.toBeNull();
    expect(exec).toHaveBeenCalledTimes(2);
  });

  it('skips environment lookup when env token is empty', async () => {
    const exec = vi.fn(async () => tokenOutput('shell-token'));
    const reader = createShellTokenReader({ env: { PF_SESSION_TOKEN: '   ', SHELL: '/bin/zsh' }, exec });

    await expect(reader.resolveToken()).resolves.toBe('shell-token');
  });
});
