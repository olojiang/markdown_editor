import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { searchMaxFileSize } from './directory-operations';
import { findExecutableOnPath } from './executable-path';
import { mainLog } from './logger';

export interface FileSearchRequest {
  query: string;
  isRegex: boolean;
  searchDir: string;
  excludeFolders: string[];
  maxResults: number;
}

export interface FileSearchMatch {
  filePath: string;
  fileName: string;
  lineNumber: number;
  column: number;
  lineContent: string;
  matchLength: number;
}

const defaultExcludeFolders = ['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', '.DS_Store'];
const searchTextExtensions = new Set([
  '.md', '.markdown', '.mdown', '.txt', '.text', '.html', '.htm',
  '.json', '.js', '.ts', '.jsx', '.tsx', '.css', '.less', '.scss',
  '.vue', '.svelte', '.xml', '.yaml', '.yml', '.toml', '.ini',
  '.sh', '.bash', '.zsh', '.py', '.rb', '.go', '.rs', '.java',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.swift', '.kt', '.lua',
  '.sql', '.graphql', '.env', '.gitignore', '.editorconfig',
  '.dockerfile', '.makefile', '.cmake',
]);

function isSearchableFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  if (searchTextExtensions.has(ext)) {
    return true;
  }
  const base = path.basename(filePath).toLowerCase();
  return ['makefile', 'dockerfile', 'readme', 'license', 'changelog'].includes(base);
}

let cachedRgPath: Promise<string | null> | undefined;

export function findRipgrepPath(): Promise<string | null> {
  if (!cachedRgPath) {
    cachedRgPath = findExecutableOnPath('rg').then((rgPath) => {
      mainLog('search.ripgrep.detect', { path: rgPath });
      return rgPath;
    });
  }
  return cachedRgPath;
}

export function parseRipgrepJsonLine(line: string): FileSearchMatch | null {
  try {
    const parsed = JSON.parse(line) as {
      type: string;
      data?: {
        path?: { text?: string };
        lines?: { text?: string };
        line_number?: number;
        submatches?: { start: number; end: number }[];
      };
    };
    if (parsed.type !== 'match' || !parsed.data) {
      return null;
    }
    const { data } = parsed;
    const filePath = data.path?.text ?? '';
    const lineContent = (data.lines?.text ?? '').replace(/\n$/, '');
    const lineNumber = data.line_number ?? 0;
    const submatch = data.submatches?.[0];
    const column = submatch ? submatch.start + 1 : 1;
    const matchLength = submatch ? submatch.end - submatch.start : 0;
    return {
      filePath: path.resolve(filePath),
      fileName: path.basename(filePath),
      lineNumber,
      column,
      lineContent,
      matchLength,
    };
  } catch {
    return null;
  }
}

export async function searchWithRipgrep(request: FileSearchRequest): Promise<FileSearchMatch[]> {
  const rgPath = await findRipgrepPath();
  if (!rgPath) {
    throw new Error('ripgrep not found');
  }

  return new Promise((resolve, reject) => {
    const args = [
      '--json',
      '--max-count', '50',
      '--max-filesize', `${searchMaxFileSize}`,
    ];

    if (!request.isRegex) {
      args.push('--fixed-strings');
    }

    const allExcludes = [...defaultExcludeFolders, ...request.excludeFolders];
    for (const folder of allExcludes) {
      const normalized = folder.replace(/\/+$/, '');
      args.push('--glob', `!${normalized}/`);
    }

    args.push('--', request.query, request.searchDir);

    mainLog('search.ripgrep.start', {
      query: request.query,
      isRegex: request.isRegex,
      searchDir: request.searchDir,
      excludeCount: allExcludes.length,
    });

    execFile(rgPath, args, {
      maxBuffer: 10 * 1024 * 1024,
      timeout: 30000,
    }, (error, stdout, stderr) => {
      const execError = error as (NodeJS.ErrnoException & { status?: number; code?: string | number }) | null;
      const exitCode = execError?.status ?? execError?.code;
      const isNoMatch = exitCode === 1 || exitCode === '1';
      if (error && exitCode === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
        mainLog('search.ripgrep.truncated', { stderr: String(stderr).slice(0, 200) });
      } else if (error && !isNoMatch && exitCode !== undefined) {
        mainLog('search.ripgrep.error', { message: error.message, exitCode });
        reject(error);
        return;
      }

      const results: FileSearchMatch[] = [];
      for (const line of String(stdout).split('\n')) {
        if (!line.trim()) {
          continue;
        }
        const match = parseRipgrepJsonLine(line);
        if (match && results.length < request.maxResults) {
          results.push(match);
        }
      }

      mainLog('search.ripgrep.complete', { resultCount: results.length });
      resolve(results);
    });
  });
}

export async function searchWithNodeFs(request: FileSearchRequest): Promise<FileSearchMatch[]> {
  const results: FileSearchMatch[] = [];
  const allExcludes = new Set([...defaultExcludeFolders, ...request.excludeFolders].map(f => f.toLowerCase()));

  let regex: RegExp;
  try {
    const pattern = request.isRegex ? request.query : request.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    regex = new RegExp(pattern, request.isRegex ? 'gm' : 'gi');
  } catch {
    return [];
  }

  async function walk(dir: string): Promise<void> {
    if (results.length >= request.maxResults) {
      return;
    }

    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= request.maxResults) {
        return;
      }

      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (!allExcludes.has(entry.name.toLowerCase())) {
          await walk(fullPath);
        }
        continue;
      }

      if (!entry.isFile() || !isSearchableFile(fullPath)) {
        continue;
      }

      try {
        const stat = await fs.stat(fullPath);
        if (stat.size > searchMaxFileSize) {
          continue;
        }
        const content = await fs.readFile(fullPath, 'utf8');
        const lines = content.split('\n');

        for (let i = 0; i < lines.length && results.length < request.maxResults; i++) {
          regex.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(lines[i])) !== null && results.length < request.maxResults) {
            results.push({
              filePath: fullPath,
              fileName: path.basename(fullPath),
              lineNumber: i + 1,
              column: match.index + 1,
              lineContent: lines[i],
              matchLength: match[0].length,
            });
            if (match[0].length === 0) {
              regex.lastIndex++;
            }
          }
        }
      } catch {
        // Skip unreadable files
      }
    }
  }

  mainLog('search.node-fs.start', { searchDir: request.searchDir, query: request.query });
  await walk(request.searchDir);
  mainLog('search.node-fs.complete', { resultCount: results.length });
  return results;
}

export async function searchFiles(request: FileSearchRequest): Promise<FileSearchMatch[]> {
  if (!request.query) {
    return [];
  }

  try {
    return await searchWithRipgrep(request);
  } catch {
    mainLog('search.ripgrep.fallback', { reason: 'ripgrep unavailable, using Node.js fs' });
    return searchWithNodeFs(request);
  }
}
