import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';

export const imageAssetExtensions = new Set(['.avif', '.gif', '.jpeg', '.jpg', '.png', '.svg', '.webp']);
export const imageMimeTypes = new Map([
  ['.avif', 'image/avif'],
  ['.gif', 'image/gif'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.webp', 'image/webp'],
]);
export const imageAssetMimeTypes = new Set(imageMimeTypes.values());
export const maxDownloadedImageBytes = 20 * 1024 * 1024;

export function relativeMarkdownPath(markdownPath: string, filePath: string): string {
  return path.relative(path.dirname(markdownPath), filePath).split(path.sep).join('/');
}

export function sanitizeAssetName(fileName: string): string {
  const extension = path.extname(fileName).toLowerCase();
  const base = path.basename(fileName, extension)
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'image';
  return `${base}${extension || '.png'}`;
}

export function uniqueAssetName(fileName: string): string {
  const sanitized = sanitizeAssetName(fileName);
  const extension = path.extname(sanitized);
  const base = path.basename(sanitized, extension);
  if (/^\d{13}$/.test(base)) {
    return sanitized;
  }
  return `${base}-${Date.now()}${extension}`;
}

export function imageExtensionFromMime(mimeType: string): string {
  if (mimeType === 'image/jpeg') {
    return '.jpg';
  }
  if (mimeType === 'image/svg+xml') {
    return '.svg';
  }
  const subtype = mimeType.startsWith('image/') ? mimeType.slice('image/'.length) : 'png';
  return imageAssetExtensions.has(`.${subtype}`) ? `.${subtype}` : '.png';
}

export function imageExtensionFromFileName(fileName: string, mimeType: string): string {
  const extension = path.extname(fileName).toLowerCase();
  return imageAssetExtensions.has(extension) ? extension : imageExtensionFromMime(mimeType);
}

function cloudTempDir(): string {
  return process.platform === 'win32' ? app.getPath('temp') : '/tmp';
}

export async function uniqueTempImagePath(fileName: string, mimeType: string): Promise<string> {
  const extension = imageExtensionFromFileName(fileName, mimeType);
  let timestamp = Date.now();
  for (;;) {
    const candidate = path.join(cloudTempDir(), `${timestamp}${extension}`);
    try {
      await fs.access(candidate);
      timestamp += 1;
    } catch {
      return candidate;
    }
  }
}
