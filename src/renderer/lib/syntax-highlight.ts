import { escapeHtml } from 'markdown-it/lib/common/utils.mjs';

const languageAliases = new Map([
  ['bash', 'shell'],
  ['cjs', 'javascript'],
  ['console', 'shell'],
  ['js', 'javascript'],
  ['jsx', 'javascript'],
  ['mjs', 'javascript'],
  ['py', 'python'],
  ['sh', 'shell'],
  ['shell-session', 'shell'],
  ['ts', 'typescript'],
  ['tsx', 'typescript'],
  ['zsh', 'shell'],
]);

const keywordGroups = {
  generic: new Set([
    'async',
    'await',
    'break',
    'case',
    'catch',
    'class',
    'const',
    'continue',
    'default',
    'def',
    'else',
    'export',
    'for',
    'from',
    'function',
    'if',
    'import',
    'in',
    'let',
    'return',
    'switch',
    'try',
    'while',
  ]),
  javascript: new Set([
    'as',
    'async',
    'await',
    'break',
    'case',
    'catch',
    'class',
    'const',
    'continue',
    'default',
    'delete',
    'do',
    'else',
    'export',
    'extends',
    'finally',
    'for',
    'from',
    'function',
    'if',
    'import',
    'in',
    'instanceof',
    'let',
    'new',
    'of',
    'return',
    'static',
    'super',
    'switch',
    'this',
    'throw',
    'try',
    'typeof',
    'var',
    'void',
    'while',
    'yield',
  ]),
  python: new Set([
    'and',
    'as',
    'assert',
    'async',
    'await',
    'break',
    'class',
    'continue',
    'def',
    'del',
    'elif',
    'else',
    'except',
    'finally',
    'for',
    'from',
    'global',
    'if',
    'import',
    'in',
    'is',
    'lambda',
    'nonlocal',
    'not',
    'or',
    'pass',
    'raise',
    'return',
    'try',
    'while',
    'with',
    'yield',
  ]),
  shell: new Set([
    'case',
    'do',
    'done',
    'elif',
    'else',
    'esac',
    'export',
    'fi',
    'for',
    'function',
    'if',
    'in',
    'local',
    'readonly',
    'return',
    'then',
    'while',
  ]),
  typescript: new Set([
    'abstract',
    'as',
    'async',
    'await',
    'break',
    'case',
    'catch',
    'class',
    'const',
    'continue',
    'default',
    'delete',
    'do',
    'else',
    'enum',
    'export',
    'extends',
    'finally',
    'for',
    'from',
    'function',
    'if',
    'implements',
    'import',
    'in',
    'interface',
    'let',
    'namespace',
    'new',
    'of',
    'private',
    'protected',
    'public',
    'readonly',
    'return',
    'static',
    'super',
    'switch',
    'this',
    'throw',
    'try',
    'type',
    'typeof',
    'var',
    'void',
    'while',
    'yield',
  ]),
};

const literals = new Set([
  'False',
  'None',
  'True',
  'false',
  'null',
  'true',
  'undefined',
]);

const builtins = new Set([
  'Array',
  'Boolean',
  'Date',
  'Error',
  'JSON',
  'Math',
  'Number',
  'Object',
  'Promise',
  'Set',
  'String',
  'console',
  'dict',
  'float',
  'int',
  'len',
  'list',
  'map',
  'print',
  'range',
  'set',
  'str',
  'tuple',
]);

function normalizeCodeLanguage(language: string): keyof typeof keywordGroups | 'json' {
  const normalized = language.trim().toLowerCase();
  const aliased = languageAliases.get(normalized) ?? normalized;

  if (aliased === 'json') {
    return 'json';
  }
  if (aliased in keywordGroups) {
    return aliased as keyof typeof keywordGroups;
  }
  return 'generic';
}

const highlightSyntaxCacheLimit = 64;
const highlightSyntaxCache = new Map<string, string>();
const whitespaceCharacterPattern = /\s/;
const whitespaceRunPattern = /\s+/y;
const numberPattern = /(?:0x[\da-f]+|0b[01]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)/iy;
const metaPattern = /@[\w$]+/y;
const wordPattern = /[A-Za-z_$][\w$]*/y;
const operatorCharacters = new Set('+-*/%=!<>&|^~?:.,;()[]{}');

function tokenSpan(kind: string, value: string): string {
  return `<span class="code-token code-token-${kind}">${escapeHtml(value)}</span>`;
}

function isWordStart(char: string): boolean {
  const code = char.charCodeAt(0);
  return (code >= 65 && code <= 90)
    || (code >= 97 && code <= 122)
    || code === 95
    || code === 36;
}

function isWordPart(char: string): boolean {
  const code = char.charCodeAt(0);
  return (code >= 48 && code <= 57) || isWordStart(char);
}

function isNumberStart(char: string): boolean {
  const code = char.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function readQuotedToken(content: string, start: number): number {
  const quote = content[start];
  const tripleQuote = quote === '"' || quote === "'" ? quote.repeat(3) : null;
  const isTripleQuote = tripleQuote !== null && content.startsWith(tripleQuote, start);
  const terminator = isTripleQuote ? tripleQuote : quote;
  let index = start + terminator.length;

  while (index < content.length) {
    if (!isTripleQuote && content[index] === '\\') {
      index += 2;
      continue;
    }
    if (content.startsWith(terminator, index)) {
      return index + terminator.length;
    }
    index += 1;
  }

  return content.length;
}

function readPattern(content: string, start: number, pattern: RegExp): number {
  pattern.lastIndex = start;
  const match = pattern.exec(content);
  return match ? start + match[0].length : start;
}

function isFunctionCall(content: string, start: number): boolean {
  let index = start;
  while (index < content.length && whitespaceCharacterPattern.test(content[index])) {
    index += 1;
  }
  return content[index] === '(';
}

function highlightSyntaxUncached(content: string, normalizedLanguage: keyof typeof keywordGroups | 'json'): string {
  const keywords = normalizedLanguage === 'json' ? new Set<string>() : keywordGroups[normalizedLanguage];
  const usesHashComments = normalizedLanguage === 'python' || normalizedLanguage === 'shell' || normalizedLanguage === 'generic';
  const usesSlashComments = normalizedLanguage === 'javascript' || normalizedLanguage === 'typescript' || normalizedLanguage === 'generic';
  let html = '';
  let index = 0;

  while (index < content.length) {
    const char = content[index];
    const next = content[index + 1];

    if (whitespaceCharacterPattern.test(char)) {
      const end = readPattern(content, index, whitespaceRunPattern);
      html += escapeHtml(content.slice(index, end));
      index = end;
      continue;
    }

    if (usesHashComments && char === '#') {
      const end = content.indexOf('\n', index);
      const tokenEnd = end === -1 ? content.length : end;
      html += tokenSpan('comment', content.slice(index, tokenEnd));
      index = tokenEnd;
      continue;
    }

    if (usesSlashComments && char === '/' && next === '/') {
      const end = content.indexOf('\n', index);
      const tokenEnd = end === -1 ? content.length : end;
      html += tokenSpan('comment', content.slice(index, tokenEnd));
      index = tokenEnd;
      continue;
    }

    if (usesSlashComments && char === '/' && next === '*') {
      const end = content.indexOf('*/', index + 2);
      const tokenEnd = end === -1 ? content.length : end + 2;
      html += tokenSpan('comment', content.slice(index, tokenEnd));
      index = tokenEnd;
      continue;
    }

    if (char === '"' || char === "'" || char === '`') {
      const end = readQuotedToken(content, index);
      html += tokenSpan('string', content.slice(index, end));
      index = end;
      continue;
    }

    if (isNumberStart(char)) {
      const end = readPattern(content, index, numberPattern);
      html += tokenSpan('number', content.slice(index, end));
      index = end;
      continue;
    }

    if (char === '@' && isWordStart(next ?? '')) {
      const end = readPattern(content, index, metaPattern);
      html += tokenSpan('meta', content.slice(index, end));
      index = end;
      continue;
    }

    if (isWordStart(char)) {
      const end = readPattern(content, index, wordPattern);
      const word = content.slice(index, end);

      if (keywords.has(word)) {
        html += tokenSpan('keyword', word);
      } else if (literals.has(word)) {
        html += tokenSpan('literal', word);
      } else if (builtins.has(word)) {
        html += tokenSpan('builtin', word);
      } else if (isFunctionCall(content, end)) {
        html += tokenSpan('function', word);
      } else {
        html += escapeHtml(word);
      }
      index = end;
      continue;
    }

    if (operatorCharacters.has(char)) {
      html += tokenSpan('operator', char);
      index += 1;
      continue;
    }

    html += escapeHtml(char);
    index += 1;
  }

  return html;
}

export function highlightSyntax(content: string, language: string): string {
  const normalizedLanguage = normalizeCodeLanguage(language);
  const cacheKey = `${normalizedLanguage}\0${content}`;
  const cached = highlightSyntaxCache.get(cacheKey);
  if (cached !== undefined) {
    highlightSyntaxCache.delete(cacheKey);
    highlightSyntaxCache.set(cacheKey, cached);
    return cached;
  }

  const html = highlightSyntaxUncached(content, normalizedLanguage);
  if (highlightSyntaxCache.size >= highlightSyntaxCacheLimit) {
    const oldestKey = highlightSyntaxCache.keys().next().value;
    if (oldestKey !== undefined) {
      highlightSyntaxCache.delete(oldestKey);
    }
  }
  highlightSyntaxCache.set(cacheKey, html);
  return html;
}
