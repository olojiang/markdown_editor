import { execFile } from 'node:child_process';

const startMarker = '__MARKDOWN_EDITOR_PF_SESSION_TOKEN_START__';
const endMarker = '__MARKDOWN_EDITOR_PF_SESSION_TOKEN_END__';
const printTokenScript = `printf '\\n${startMarker}%s${endMarker}\\n' "$PF_SESSION_TOKEN"`;

export type ShellExec = (
  shell: string,
  args: string[],
  options: { encoding: 'utf8'; stdio: ['ignore', 'pipe', 'ignore']; timeout: number },
) => Promise<string>;

export interface ShellTokenReaderOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  exec?: ShellExec;
}

export interface ShellTokenReader {
  readFromShell(): Promise<string | null>;
  resolveToken(): Promise<string | null>;
}

const defaultExec: ShellExec = (shell, args, options) => new Promise((resolve, reject) => {
  execFile(shell, args, options, (error, stdout) => {
    if (error) {
      reject(error);
      return;
    }
    resolve(String(stdout));
  });
});

export function parsePfSessionTokenOutput(output: string): string | null {
  const token = output.match(new RegExp(`${startMarker}([\\s\\S]*?)${endMarker}`))?.[1]?.trim();
  return token || null;
}

export function createShellTokenReader(options: ShellTokenReaderOptions = {}): ShellTokenReader {
  const env = options.env ?? process.env;
  const timeoutMs = options.timeoutMs ?? 3000;
  const exec = options.exec ?? defaultExec;
  let cachedToken: Promise<string | null> | undefined;

  async function lookupFromShell(): Promise<string | null> {
    const shells = Array.from(new Set([env.SHELL, '/bin/zsh'].filter((shell): shell is string => Boolean(shell))));
    for (const shell of shells) {
      try {
        const output = await exec(shell, ['-ic', printTokenScript], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: timeoutMs,
        });
        const token = parsePfSessionTokenOutput(output);
        if (token) {
          return token;
        }
      } catch {
        // GUI-launched Electron apps may not inherit shell env; this fallback is best-effort.
      }
    }
    return null;
  }

  function readFromShell(): Promise<string | null> {
    if (!cachedToken) {
      cachedToken = lookupFromShell();
    }
    return cachedToken;
  }

  return {
    readFromShell,
    async resolveToken() {
      const envToken = env.PF_SESSION_TOKEN?.trim();
      if (envToken) {
        return envToken;
      }
      return readFromShell();
    },
  };
}
