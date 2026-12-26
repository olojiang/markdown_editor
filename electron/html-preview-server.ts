import fsSync from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export interface HtmlPreviewPayload {
  filePath: string | null;
  content: string;
}

interface HtmlPreviewEntry {
  baseDir: string | null;
  content: string;
  createdAt: number;
}

const htmlPreviewMimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.htm', 'text/html; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml; charset=utf-8'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.webp', 'image/webp'],
]);

let htmlPreviewServer: http.Server | null = null;
let htmlPreviewServerPort: number | null = null;
let htmlPreviewCounter = 0;
const htmlPreviewEntries = new Map<string, HtmlPreviewEntry>();
const htmlPreviewMaxEntries = 40;
const htmlPreviewIdSearchParam = 'markdown-preview-id';

function htmlPreviewMimeType(filePath: string): string {
  return htmlPreviewMimeTypes.get(path.extname(filePath).toLowerCase()) ?? 'application/octet-stream';
}

function pruneHtmlPreviewEntries(): void {
  while (htmlPreviewEntries.size > htmlPreviewMaxEntries) {
    const oldest = Array.from(htmlPreviewEntries.entries())
      .sort((first, second) => first[1].createdAt - second[1].createdAt)[0];
    if (!oldest) {
      return;
    }
    htmlPreviewEntries.delete(oldest[0]);
  }
}

function htmlPreviewEntryFromRequest(requestUrl: URL, referer?: string): HtmlPreviewEntry | null {
  const directId = requestUrl.searchParams.get(htmlPreviewIdSearchParam);
  const queryEntry = directId ? htmlPreviewEntries.get(directId) : null;
  if (queryEntry) {
    return queryEntry;
  }

  const match = requestUrl.pathname.match(/^\/preview\/([^/]+)(?:\/.*)?$/);
  const directEntry = match ? htmlPreviewEntries.get(match[1]) : null;
  if (directEntry) {
    return directEntry;
  }

  if (!referer) {
    return null;
  }

  try {
    const refererUrl = new URL(referer);
    const refererId = refererUrl.searchParams.get(htmlPreviewIdSearchParam);
    const refererQueryEntry = refererId ? htmlPreviewEntries.get(refererId) : null;
    if (refererQueryEntry) {
      return refererQueryEntry;
    }

    const refererMatch = refererUrl.pathname.match(/^\/preview\/([^/]+)(?:\/.*)?$/);
    return refererMatch ? htmlPreviewEntries.get(refererMatch[1]) ?? null : null;
  } catch {
    return null;
  }
}

function htmlPreviewRelativePath(requestUrl: URL): string | null | undefined {
  if (requestUrl.searchParams.has(htmlPreviewIdSearchParam) && requestUrl.pathname === '/') {
    return null;
  }

  const previewMatch = requestUrl.pathname.match(/^\/preview\/[^/]+\/?(.*)$/);
  const rawPath = previewMatch ? previewMatch[1] : requestUrl.pathname.replace(/^\/+/, '');
  let decodedPath = '';
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return undefined;
  }
  if (!decodedPath || decodedPath === 'index.html') {
    return null;
  }
  return decodedPath;
}

function htmlPreviewStaticPath(entry: HtmlPreviewEntry, relativePath: string): string | null {
  if (!entry.baseDir) {
    return null;
  }

  const resolved = path.resolve(entry.baseDir, relativePath);
  const baseDir = path.resolve(entry.baseDir);
  if (resolved !== baseDir && !resolved.startsWith(`${baseDir}${path.sep}`)) {
    return null;
  }
  return resolved;
}

function sendHtmlPreviewResponse(response: http.ServerResponse, statusCode: number, body: string | Buffer, contentType: string): void {
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': contentType,
  });
  response.end(body);
}

function injectHtmlPreviewScrollStyles(content: string): string {
  const style = [
    '<style data-markdown-preview-scroll>',
    'html,body{min-height:100%;overflow:auto!important;scrollbar-gutter:stable;}',
    'html::-webkit-scrollbar,body::-webkit-scrollbar{display:block!important;width:12px!important;height:12px!important;}',
    'html::-webkit-scrollbar-thumb,body::-webkit-scrollbar-thumb{background:rgba(100,116,139,.55)!important;border:3px solid transparent!important;border-radius:999px!important;background-clip:content-box!important;}',
    'html::-webkit-scrollbar-track,body::-webkit-scrollbar-track{background:transparent!important;}',
    '</style>',
  ].join('');
  if (/<\/head>/i.test(content)) {
    return content.replace(/<\/head>/i, `${style}</head>`);
  }
  return `${style}${content}`;
}

function handleHtmlPreviewRequest(request: http.IncomingMessage, response: http.ServerResponse): void {
  if (!request.url) {
    sendHtmlPreviewResponse(response, 400, 'Bad Request', 'text/plain; charset=utf-8');
    return;
  }

  const requestUrl = new URL(request.url, `http://${request.headers.host ?? '127.0.0.1'}`);
  const entry = htmlPreviewEntryFromRequest(requestUrl, request.headers.referer);
  if (!entry) {
    sendHtmlPreviewResponse(response, 404, 'Preview not found', 'text/plain; charset=utf-8');
    return;
  }

  const relativePath = htmlPreviewRelativePath(requestUrl);
  if (relativePath === undefined) {
    sendHtmlPreviewResponse(response, 400, 'Bad Request', 'text/plain; charset=utf-8');
    return;
  }

  if (!relativePath) {
    sendHtmlPreviewResponse(response, 200, injectHtmlPreviewScrollStyles(entry.content), 'text/html; charset=utf-8');
    return;
  }

  const staticPath = htmlPreviewStaticPath(entry, relativePath);
  if (!staticPath) {
    sendHtmlPreviewResponse(response, 403, 'Forbidden', 'text/plain; charset=utf-8');
    return;
  }

  fsSync.readFile(staticPath, (error, data) => {
    if (error) {
      sendHtmlPreviewResponse(response, 404, 'Not found', 'text/plain; charset=utf-8');
      return;
    }
    sendHtmlPreviewResponse(response, 200, data, htmlPreviewMimeType(staticPath));
  });
}

async function ensureHtmlPreviewServer(): Promise<number> {
  if (htmlPreviewServerPort !== null) {
    return htmlPreviewServerPort;
  }

  htmlPreviewServer = http.createServer(handleHtmlPreviewRequest);
  await new Promise<void>((resolve, reject) => {
    htmlPreviewServer?.once('error', reject);
    htmlPreviewServer?.listen(0, '127.0.0.1', () => resolve());
  });
  const address = htmlPreviewServer.address();
  if (!address || typeof address === 'string') {
    throw new Error('Unable to start HTML preview server.');
  }
  htmlPreviewServerPort = address.port;
  return htmlPreviewServerPort;
}

export async function htmlPreviewUrl(payload: HtmlPreviewPayload): Promise<string> {
  const port = await ensureHtmlPreviewServer();
  const id = `${Date.now()}-${htmlPreviewCounter++}`;
  htmlPreviewEntries.set(id, {
    baseDir: payload.filePath ? path.dirname(path.resolve(payload.filePath)) : null,
    content: payload.content,
    createdAt: Date.now(),
  });
  pruneHtmlPreviewEntries();
  return `http://127.0.0.1:${port}/?${htmlPreviewIdSearchParam}=${encodeURIComponent(id)}`;
}


export function closeHtmlPreviewServer(): void {
  htmlPreviewServer?.close();
  htmlPreviewServer = null;
  htmlPreviewServerPort = null;
  htmlPreviewEntries.clear();
}
