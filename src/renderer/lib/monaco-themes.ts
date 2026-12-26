import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api.js';

export function defineMonacoThemes(monaco: typeof Monaco): void {
  monaco.editor.defineTheme('markdown-light', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'tag.html', foreground: '0f766e' },
      { token: 'delimiter.html', foreground: '64748b' },
      { token: 'metatag.html', foreground: '7c3aed' },
      { token: 'attribute.name.html', foreground: 'b45309' },
      { token: 'attribute.value.html', foreground: '0969da' },
      { token: 'string.key.json', foreground: '0969da' },
      { token: 'string.value.json', foreground: '0f766e' },
      { token: 'number.json', foreground: 'b45309' },
      { token: 'keyword.json', foreground: '7c3aed' },
      { token: 'delimiter.bracket.json', foreground: '64748b' },
      { token: 'delimiter.array.json', foreground: '64748b' },
      { token: 'delimiter.colon.json', foreground: '64748b' },
      { token: 'delimiter.comma.json', foreground: '64748b' },
    ],
    colors: {
      'editor.background': '#fbfdff',
      'editor.foreground': '#172026',
      'editorCursor.foreground': '#0b7a75',
      'editor.lineHighlightBackground': '#d9e8f255',
    },
  });
  monaco.editor.defineTheme('markdown-dark', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'tag.html', foreground: '5eead4' },
      { token: 'delimiter.html', foreground: '94a3b8' },
      { token: 'metatag.html', foreground: 'c4b5fd' },
      { token: 'attribute.name.html', foreground: 'f8c471' },
      { token: 'attribute.value.html', foreground: '8ec5ff' },
      { token: 'string.key.json', foreground: '8ec5ff' },
      { token: 'string.value.json', foreground: '5eead4' },
      { token: 'number.json', foreground: 'f8c471' },
      { token: 'keyword.json', foreground: 'c4b5fd' },
      { token: 'delimiter.bracket.json', foreground: '94a3b8' },
      { token: 'delimiter.array.json', foreground: '94a3b8' },
      { token: 'delimiter.colon.json', foreground: '94a3b8' },
      { token: 'delimiter.comma.json', foreground: '94a3b8' },
    ],
    colors: {
      'editor.background': '#0f1724',
      'editor.foreground': '#e5edf6',
      'editorCursor.foreground': '#5eead4',
      'editor.lineHighlightBackground': '#123b3c66',
    },
  });
  monaco.editor.defineTheme('markdown-eye', {
    base: 'vs',
    inherit: true,
    rules: [
      { token: 'tag.html', foreground: '557a35' },
      { token: 'delimiter.html', foreground: '65755d' },
      { token: 'metatag.html', foreground: '7c4d25' },
      { token: 'attribute.name.html', foreground: '9a5319' },
      { token: 'attribute.value.html', foreground: '1d6e7d' },
      { token: 'string.key.json', foreground: '1d6e7d' },
      { token: 'string.value.json', foreground: '557a35' },
      { token: 'number.json', foreground: '9f6a13' },
      { token: 'keyword.json', foreground: '7c4d25' },
      { token: 'delimiter.bracket.json', foreground: '65755d' },
      { token: 'delimiter.array.json', foreground: '65755d' },
      { token: 'delimiter.colon.json', foreground: '65755d' },
      { token: 'delimiter.comma.json', foreground: '65755d' },
    ],
    colors: {
      'editor.background': '#fffef2',
      'editor.foreground': '#243024',
      'editorCursor.foreground': '#557a35',
      'editor.lineHighlightBackground': '#dfead066',
    },
  });
}

