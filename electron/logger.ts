import { app } from 'electron';
import fsSync from 'node:fs';
import path from 'node:path';

export function mainLog(event: string, payload: Record<string, unknown> = {}): void {
  const record = {
    event,
    payload,
    timestamp: new Date().toISOString(),
  };
  console.info('[markdown-editor:main]', record);
  try {
    fsSync.mkdirSync(app.getPath('userData'), { recursive: true });
    fsSync.appendFileSync(
      path.join(app.getPath('userData'), 'markdown-editor-debug.log'),
      `${JSON.stringify(record)}\n`,
      'utf8',
    );
  } catch {
    // Debug logging must never block app behavior.
  }
}
