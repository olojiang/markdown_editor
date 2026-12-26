import fs from 'node:fs';
import path from 'node:path';

const partialNames = ['base', 'shell', 'workspace', 'editor', 'preview', 'modals', 'panels'];

export function readStylesSource(): string {
  return partialNames
    .map((name) => fs.readFileSync(path.join(process.cwd(), 'src/renderer/styles', `${name}.less`), 'utf8'))
    .join('\n');
}
