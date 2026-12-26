import { app, BrowserWindow, clipboard, dialog, ipcMain, net, protocol, shell } from 'electron';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listWorkspaceDirectory } from './directory-operations';
import {
  decodeTextBuffer,
  defaultTextEncoding,
  encodeTextBuffer,
  normalizeTextEncoding,
  type TextEncoding,
} from './text-encoding';
import {
  sessionShutdownWasCleanSync,
  writeSessionShutdownStatusSync,
} from './session-storage';
import {
  isSupportedDocumentPath,
  renameDocumentFile,
  supportedDocumentExtensions,
} from './file-operations';
import { buildApplicationMenu } from './app-menu';
import { closeHtmlPreviewServer, htmlPreviewUrl, type HtmlPreviewPayload } from './html-preview-server';
import { mainLog } from './logger';
import { uploadCloudImage, type CloudImageUploadRequest } from './cloud-upload';
import {
  imageAssetExtensions,
  imageMimeTypes,
} from './image-assets';
import {
  downloadImageAsset,
  listImageAssets,
  markdownAssetDir,
  saveImageAsset,
  saveTempImageAsset,
} from './image-asset-service';
import { searchFiles, type FileSearchRequest } from './file-search';
import {
  openFilePathsForHistory,
  readSession,
  recentFilesHistoryPath,
  saveSession,
  saveSessionSync,
  sessionShutdownMarkerPath,
  type MarkdownSession,
} from './session-store';

const isDev = !app.isPackaged && process.env.MARKDOWN_EDITOR_FORCE_PROD !== '1';
const devServerUrl = 'http://127.0.0.1:26543';
const appTitle = 'Markdown 纪';
app.setName(appTitle);
if (process.env.MARKDOWN_EDITOR_USER_DATA_DIR) {
  app.setPath('userData', process.env.MARKDOWN_EDITOR_USER_DATA_DIR);
}
const externalUrlProtocols = new Set(['http:', 'https:', 'mailto:', 'tel:']);
let mainWindow: BrowserWindow | null = null;
let pendingExternalMarkdownPath: string | null = null;
let rendererReadyForExternalOpen = false;
let launchMarkdownPathConsumed = false;
let closeConfirmed = false;
const watchedMarkdownFiles = new Map<string, fsSync.FSWatcher>();
const markdownChangeTimers = new Map<string, NodeJS.Timeout>();
const markdownFileEncodings = new Map<string, TextEncoding>();

interface MarkdownFile {
  path: string;
  name: string;
  content: string;
  encoding: TextEncoding;
  size: number;
  modifiedAt: number;
}

interface MarkdownOpenRequest {
  file: MarkdownFile;
  external: boolean;
}

interface ExportDocumentPayload {
  markdownPath: string;
  title: string;
  bodyHtml: string;
  theme: MarkdownSession['theme'];
}

function markdownPathFromLaunchValue(value: string): string | null {
  try {
    const filePath = value.startsWith('file://') ? fileURLToPath(value) : value;
    return isSupportedDocumentPath(filePath) ? path.resolve(filePath) : null;
  } catch {
    return null;
  }
}

function markdownBaseName(markdownPath: string): string {
  return path.basename(markdownPath, path.extname(markdownPath));
}

function isAppNavigationUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (isDev) {
      return parsed.origin === new URL(devServerUrl).origin;
    }
    return parsed.protocol === 'file:' && fileURLToPath(parsed) === path.join(__dirname, '../dist/index.html');
  } catch {
    return false;
  }
}

function resolveExternalLinkUrl(linkUrl: string, baseMarkdownPath?: string | null): URL | null {
  const trimmed = linkUrl.trim();
  if (!trimmed || trimmed.startsWith('#')) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    return externalUrlProtocols.has(parsed.protocol) || parsed.protocol === 'file:' ? parsed : null;
  } catch {
    if (!baseMarkdownPath) {
      return null;
    }
  }

  try {
    const baseDirUrl = pathToFileURL(`${path.dirname(baseMarkdownPath)}${path.sep}`);
    return new URL(trimmed, baseDirUrl);
  } catch {
    return null;
  }
}

async function openLinkOutsideApp(linkUrl: string, baseMarkdownPath?: string | null): Promise<boolean> {
  const parsed = resolveExternalLinkUrl(linkUrl, baseMarkdownPath);
  if (!parsed) {
    return false;
  }

  if (externalUrlProtocols.has(parsed.protocol)) {
    await shell.openExternal(parsed.toString());
    return true;
  }

  if (parsed.protocol === 'file:') {
    await shell.openPath(fileURLToPath(parsed));
    return true;
  }

  return false;
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function assetPathFromRelative(markdownPath: string, relativePath: string): string {
  const resolved = path.resolve(path.dirname(markdownPath), relativePath);
  const assetDir = path.resolve(markdownAssetDir(markdownPath));
  if (!resolved.startsWith(`${assetDir}${path.sep}`)) {
    throw new Error('Asset path is outside the document asset directory.');
  }
  return resolved;
}

async function readMarkdownFile(filePath: string, encoding?: unknown): Promise<MarkdownFile> {
  const resolvedPath = path.resolve(filePath);
  if (!isSupportedDocumentPath(resolvedPath)) {
    throw new Error('Only Markdown, HTML, text, and JSON files can be opened.');
  }

  const canonicalPath = await fs.realpath(resolvedPath).catch(() => resolvedPath);
  const [data, stat] = await Promise.all([
    fs.readFile(canonicalPath),
    fs.stat(canonicalPath),
  ]);
  const decoded = decodeTextBuffer(data, encoding);
  const file = {
    path: canonicalPath,
    name: path.basename(canonicalPath),
    content: decoded.content,
    encoding: decoded.encoding,
    size: stat.size,
    modifiedAt: stat.mtimeMs,
  };
  markdownFileEncodings.set(canonicalPath, decoded.encoding);
  watchMarkdownFile(canonicalPath);
  return file;
}

function sendMarkdownFileChanged(filePath: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  void Promise.all([fs.readFile(filePath), fs.stat(filePath)])
    .then(([data, stat]) => {
      const decoded = decodeTextBuffer(data, markdownFileEncodings.get(filePath) ?? defaultTextEncoding);
      mainWindow?.webContents.send('markdown:file-changed', {
        path: filePath,
        name: path.basename(filePath),
        content: decoded.content,
        encoding: decoded.encoding,
        size: stat.size,
        modifiedAt: stat.mtimeMs,
      } satisfies MarkdownFile);
    })
    .catch(() => {
      closeMarkdownWatcher(filePath);
    });
}

function scheduleMarkdownFileChanged(filePath: string): void {
  const previousTimer = markdownChangeTimers.get(filePath);
  if (previousTimer) {
    clearTimeout(previousTimer);
  }

  markdownChangeTimers.set(filePath, setTimeout(() => {
    markdownChangeTimers.delete(filePath);
    sendMarkdownFileChanged(filePath);
  }, 120));
}

function closeMarkdownWatcher(filePath: string): void {
  const timer = markdownChangeTimers.get(filePath);
  if (timer) {
    clearTimeout(timer);
    markdownChangeTimers.delete(filePath);
  }

  watchedMarkdownFiles.get(filePath)?.close();
  watchedMarkdownFiles.delete(filePath);
  markdownFileEncodings.delete(filePath);
}

function watchMarkdownFile(filePath: string): void {
  if (watchedMarkdownFiles.has(filePath)) {
    return;
  }

  try {
    const watcher = fsSync.watch(filePath, (eventType) => {
      if (eventType === 'change' || eventType === 'rename') {
        scheduleMarkdownFileChanged(filePath);
      }
    });
    watcher.on('error', () => closeMarkdownWatcher(filePath));
    watchedMarkdownFiles.set(filePath, watcher);
  } catch {
    // Some filesystems do not support fs.watch; opening still works without live refresh.
  }
}

function markdownPathFromArgv(argv: string[]): string | null {
  for (const arg of argv) {
    if (arg.startsWith('-')) {
      continue;
    }

    const filePath = markdownPathFromLaunchValue(arg);
    if (filePath) {
      return filePath;
    }
  }

  return null;
}

async function createOpenRequest(filePath: string, external: boolean): Promise<MarkdownOpenRequest> {
  return {
    file: await readMarkdownFile(filePath),
    external,
  };
}

async function dispatchExternalMarkdownPath(filePath: string): Promise<void> {
  pendingExternalMarkdownPath = filePath;
  if (!app.isReady()) {
    return;
  }
  if (!mainWindow || mainWindow.isDestroyed()) {
    await createWindow();
    return;
  }

  if (mainWindow.webContents.isLoading()) {
    return;
  }
  if (!rendererReadyForExternalOpen) {
    return;
  }

  try {
    mainWindow.webContents.send('markdown:external-open', await createOpenRequest(filePath, true));
    pendingExternalMarkdownPath = null;
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  } catch {
    dialog.showErrorBox(appTitle, `无法打开文档：${filePath}`);
  }
}

function exportHtmlDocument(payload: ExportDocumentPayload): string {
  const themeClass = `theme-${payload.theme}`;
  return [
    '<!doctype html>',
    `<html lang="zh-CN" class="${themeClass}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtmlText(payload.title)}</title>`,
    '<style>',
    ':root{font-family:Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172026;background:#fff;}',
    'body{margin:0;background:#fff;color:#172026;}',
    'main{max-width:860px;margin:0 auto;padding:40px 28px 72px;}',
    'h1,h2,h3,h4{line-height:1.25;color:inherit;}',
    'p,li,blockquote,table{line-height:1.65;}',
    'a{color:#0b7a75;}',
    'blockquote{border-left:3px solid #c2cbd2;margin-left:0;padding-left:14px;color:#66717a;}',
    'pre{background:#f4f7f9;border:1px solid #d5dce1;border-radius:6px;overflow:auto;padding:12px;}',
    'code{font-family:"SFMono-Regular",Consolas,"Liberation Mono",monospace;}',
    'table{border-collapse:collapse;width:100%;}td,th{border:1px solid #d5dce1;padding:6px 8px;}',
    'img,svg{max-width:100%;height:auto;}',
    '.mermaid-actions{display:none;}',
    '.theme-dark body{background:#111827;color:#e5edf6;}.theme-dark pre{background:#111827;border-color:#334155;}',
    '</style>',
    '</head>',
    '<body>',
    `<main>${payload.bodyHtml}</main>`,
    '</body>',
    '</html>',
  ].join('');
}

async function exportHtmlFile(payload: ExportDocumentPayload): Promise<string | null> {
  const result = await dialog.showSaveDialog({
    defaultPath: path.join(path.dirname(payload.markdownPath), `${markdownBaseName(payload.markdownPath)}.html`),
    filters: [{ name: 'HTML', extensions: ['html'] }],
  });
  if (result.canceled || !result.filePath) {
    return null;
  }

  await fs.writeFile(result.filePath, exportHtmlDocument(payload), 'utf8');
  return result.filePath;
}

async function saveMarkdownFileAs(content: string, defaultName: string, encoding?: unknown): Promise<MarkdownFile | null> {
  const result = await dialog.showSaveDialog({
    defaultPath: defaultName || '未命名.md',
    filters: [
      { name: 'Supported Documents', extensions: supportedDocumentExtensions },
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown'] },
      { name: 'HTML', extensions: ['html', 'htm'] },
      { name: 'Text', extensions: ['txt', 'text'] },
      { name: 'JSON', extensions: ['json'] },
    ],
  });

  if (result.canceled || !result.filePath) {
    return null;
  }

  const normalizedEncoding = normalizeTextEncoding(encoding);
  await fs.writeFile(result.filePath, encodeTextBuffer(content, normalizedEncoding));
  return readMarkdownFile(result.filePath, normalizedEncoding);
}

async function exportPdfFile(payload: ExportDocumentPayload): Promise<string | null> {
  const result = await dialog.showSaveDialog({
    defaultPath: path.join(path.dirname(payload.markdownPath), `${markdownBaseName(payload.markdownPath)}.pdf`),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) {
    return null;
  }

  const printWindow = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(exportHtmlDocument(payload))}`);
    const pdf = await printWindow.webContents.printToPDF({
      pageSize: 'A4',
      printBackground: true,
    });
    await fs.writeFile(result.filePath, pdf);
    return result.filePath;
  } finally {
    printWindow.destroy();
  }
}

function registerMarkdownAssetProtocol(): void {
  protocol.handle('markdown-asset', async (request) => {
    const url = new URL(request.url);
    const filePath = url.searchParams.get('path');
    const extension = path.extname(filePath ?? '').toLowerCase();
    if (!filePath || !path.isAbsolute(filePath) || !imageAssetExtensions.has(extension)) {
      return new Response('Not found', { status: 404 });
    }

    try {
      return new Response(await fs.readFile(filePath), {
        headers: {
          'content-type': imageMimeTypes.get(extension) ?? 'application/octet-stream',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

async function createWindow(): Promise<void> {
  const window = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    show: false,
    title: appTitle,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  mainWindow = window;
  rendererReadyForExternalOpen = false;
  window.once('ready-to-show', () => {
    if (window.isDestroyed()) {
      return;
    }
    window.maximize();
    window.show();
  });
  window.on('closed', () => {
    mainLog('window.closed');
    if (mainWindow === window) {
      mainWindow = null;
    }
  });
  window.on('close', (event) => {
    mainLog('window.close-requested', {
      closeConfirmed,
      isDestroyed: window.isDestroyed(),
    });
    if (closeConfirmed) {
      return;
    }

    event.preventDefault();
    mainLog('window.close-forward-to-renderer');
    window.webContents.send('app:close-request');
  });
  window.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown'
      && input.key.toLowerCase() === 'i'
      && (input.meta || input.control)
      && input.alt
      && !input.shift
    ) {
      mainLog('devtools.shortcut-toggle', {
        isDev,
        isDevToolsOpened: window.webContents.isDevToolsOpened(),
      });
      event.preventDefault();
      window.webContents.toggleDevTools();
      return;
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    void openLinkOutsideApp(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (isAppNavigationUrl(url)) {
      return;
    }

    event.preventDefault();
    void openLinkOutsideApp(url);
  });
  if (isDev) {
    await window.loadURL(devServerUrl);
  } else {
    await window.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

ipcMain.handle('markdown:open', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Supported Documents', extensions: supportedDocumentExtensions },
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown'] },
      { name: 'HTML', extensions: ['html', 'htm'] },
      { name: 'Text', extensions: ['txt', 'text'] },
      { name: 'JSON', extensions: ['json'] },
    ],
  });

  if (result.canceled || !result.filePaths[0]) {
    return null;
  }

  const file = await readMarkdownFile(result.filePaths[0]);
  await saveSession({ ...(await readSession()), filePath: file.path, scrollTop: 0 });
  return file;
});

ipcMain.handle('directory:choose', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
  return result.canceled ? null : result.filePaths[0] ?? null;
});

ipcMain.handle('directory:list', async (_event, rootPath: string, directoryPath: string, contentQuery?: string) => {
  return listWorkspaceDirectory(rootPath, directoryPath, contentQuery);
});

ipcMain.handle('markdown:take-launch-file', async () => {
  const filePath = pendingExternalMarkdownPath
    ?? (launchMarkdownPathConsumed ? null : markdownPathFromArgv(process.argv));
  launchMarkdownPathConsumed = true;

  if (!filePath) {
    return null;
  }

  pendingExternalMarkdownPath = null;
  return createOpenRequest(filePath, true);
});

ipcMain.handle('markdown:ready-for-external-open', async () => {
  rendererReadyForExternalOpen = true;
  if (pendingExternalMarkdownPath) {
    await dispatchExternalMarkdownPath(pendingExternalMarkdownPath);
  }
});

ipcMain.handle('markdown:read-last', async () => {
  const session = await readSession();
  if (!session.filePath) {
    return null;
  }

  try {
    return await readMarkdownFile(session.filePath);
  } catch {
    await saveSession({ ...(await readSession()), filePath: null, scrollTop: 0 });
    return null;
  }
});

ipcMain.handle('markdown:read-path', async (_event, filePath: string, encoding?: string) => {
  return readMarkdownFile(filePath, encoding);
});

ipcMain.handle('markdown:save', async (_event, filePath: string, content: string, encoding?: string) => {
  const normalizedEncoding = normalizeTextEncoding(encoding);
  await fs.writeFile(filePath, encodeTextBuffer(content, normalizedEncoding));
  return readMarkdownFile(filePath, normalizedEncoding);
});

ipcMain.handle('markdown:rename', async (_event, filePath: string, newName: string) => {
  const resolvedPath = path.resolve(filePath);
  const encoding = markdownFileEncodings.get(resolvedPath);
  const renamedPath = await renameDocumentFile(resolvedPath, newName);
  closeMarkdownWatcher(resolvedPath);
  markdownFileEncodings.delete(resolvedPath);
  return readMarkdownFile(renamedPath, encoding);
});

ipcMain.handle('markdown:save-as', async (_event, content: string, defaultName: string, encoding?: string) => {
  return saveMarkdownFileAs(content, defaultName, encoding);
});

ipcMain.handle('markdown:reveal-in-folder', async (_event, filePath: string) => {
  shell.showItemInFolder(path.resolve(filePath));
});

ipcMain.handle('app:open-external-link', async (_event, linkUrl: string, baseMarkdownPath?: string | null) => {
  return openLinkOutsideApp(linkUrl, baseMarkdownPath);
});

ipcMain.handle('html-preview:url', async (_event, payload: HtmlPreviewPayload) => {
  return htmlPreviewUrl(payload);
});

ipcMain.handle('markdown:export-html', async (_event, payload: ExportDocumentPayload) => {
  return exportHtmlFile(payload);
});

ipcMain.handle('markdown:export-pdf', async (_event, payload: ExportDocumentPayload) => {
  return exportPdfFile(payload);
});

ipcMain.handle('asset:save-image', async (_event, markdownPath: string, fileName: string, data: ArrayBuffer, mimeType: string) => {
  return saveImageAsset(markdownPath, fileName, data, mimeType);
});

ipcMain.handle('asset:download-image', async (_event, markdownPath: string, sourceUrl: string) => {
  return downloadImageAsset(markdownPath, sourceUrl);
});

ipcMain.handle('asset:save-temp-image', async (_event, fileName: string, data: ArrayBuffer, mimeType: string) => {
  return saveTempImageAsset(fileName, data, mimeType);
});

ipcMain.handle('asset:upload-cloud-image', async (_event, payload: CloudImageUploadRequest) => {
  return uploadCloudImage(payload);
});

ipcMain.handle('asset:import-image', async (_event, markdownPath: string) => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: Array.from(imageAssetExtensions).map((extension) => extension.slice(1)) }],
  });
  if (result.canceled || !result.filePaths[0]) {
    return null;
  }

  const sourcePath = result.filePaths[0];
  return saveImageAsset(markdownPath, path.basename(sourcePath), await fs.readFile(sourcePath), `image/${path.extname(sourcePath).slice(1)}`);
});

ipcMain.handle('asset:list', async (_event, markdownPath: string) => {
  return listImageAssets(markdownPath);
});

ipcMain.handle('asset:delete', async (_event, markdownPath: string, relativePath: string) => {
  await fs.unlink(assetPathFromRelative(markdownPath, relativePath));
  return listImageAssets(markdownPath);
});

ipcMain.handle('session:get', async (event) => {
  const session = await readSession();
  mainLog('session.get.responded', {
    senderId: event.sender.id,
    tabCount: session.tabs.length,
    openFiles: openFilePathsForHistory(session),
  });
  return session;
});
ipcMain.handle('session:open-recent-files-history', async () => {
  const historyPath = recentFilesHistoryPath();
  if (!fsSync.existsSync(historyPath)) fsSync.writeFileSync(historyPath, '', 'utf8');
  await shell.openPath(historyPath);
});
ipcMain.handle('session:save', async (_event, session: MarkdownSession) => {
  await saveSession(session);
});

ipcMain.on('session:save-sync', (event, session: MarkdownSession) => {
  saveSessionSync(session);
  event.returnValue = true;
});

ipcMain.handle('app:quit', () => {
  mainLog('app.quit-requested');
  app.quit();
});

function confirmApplicationClose(): void {
  mainLog('app.confirm-close', {
    hasMainWindow: Boolean(mainWindow),
    closeConfirmed,
  });
  closeConfirmed = true;
  setImmediate(() => {
    mainLog('app.confirm-close.execute', {
      hasMainWindow: Boolean(mainWindow),
      closeConfirmed,
    });
    mainWindow?.close();
  });
}

ipcMain.handle('app:confirm-close', () => {
  mainLog('ipc.app.confirm-close');
  confirmApplicationClose();
});

ipcMain.on('app:confirm-close-sync', (event) => {
  mainLog('ipc.app.confirm-close-sync');
  confirmApplicationClose();
  event.returnValue = true;
});

ipcMain.on('app:read-clipboard-sync', (event) => {
  try {
    event.returnValue = {
      formats: clipboard.availableFormats(),
      html: clipboard.readHTML(),
      text: clipboard.readText(),
    };
  } catch (error) {
    mainLog('ipc.app.read-clipboard-sync.failed', {
      message: error instanceof Error ? error.message : String(error),
    });
    event.returnValue = { formats: [], html: '', text: '' };
  }
});

ipcMain.handle('app:read-clipboard-image', () => {
  try {
    const image = clipboard.readImage();
    if (image.isEmpty()) {
      return null;
    }
    const pngBuffer = image.toPNG();
    return {
      data: pngBuffer.buffer.slice(pngBuffer.byteOffset, pngBuffer.byteOffset + pngBuffer.byteLength),
      mimeType: 'image/png',
    };
  } catch (error) {
    mainLog('ipc.app.read-clipboard-image.failed', {
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
});

ipcMain.handle('search:in-files', async (_event, request: FileSearchRequest) => searchFiles(request));

ipcMain.handle('app:debug-log', (_event, eventName: string, payload: Record<string, unknown> = {}) => {
  mainLog(`renderer.${eventName}`, payload);
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  const markdownPath = markdownPathFromLaunchValue(filePath);
  if (!markdownPath) {
    return;
  }
  void dispatchExternalMarkdownPath(markdownPath);
});

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const filePath = markdownPathFromArgv(argv);
    if (filePath) {
      void dispatchExternalMarkdownPath(filePath);
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });
}

app.whenReady().then(async () => {
  const previousShutdownWasClean = sessionShutdownWasCleanSync(sessionShutdownMarkerPath()) ?? true;
  writeSessionShutdownStatusSync(sessionShutdownMarkerPath(), false);
  mainLog('session.shutdown-state.loaded', { previousShutdownWasClean });
  buildApplicationMenu(appTitle, () => mainWindow);
  registerMarkdownAssetProtocol();
  pendingExternalMarkdownPath = pendingExternalMarkdownPath ?? markdownPathFromArgv(process.argv);
  await createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('before-quit', () => {
  Array.from(watchedMarkdownFiles.keys()).forEach(closeMarkdownWatcher);
  closeHtmlPreviewServer();
});

app.on('will-quit', () => {
  writeSessionShutdownStatusSync(sessionShutdownMarkerPath(), true);
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow();
  }
});
