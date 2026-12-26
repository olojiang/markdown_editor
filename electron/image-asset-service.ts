import { net } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  imageAssetExtensions,
  imageAssetMimeTypes,
  imageExtensionFromMime,
  imageMimeTypes,
  maxDownloadedImageBytes,
  relativeMarkdownPath,
  uniqueAssetName,
  uniqueTempImagePath,
} from './image-assets';

export interface ImageAsset {
  name: string;
  relativePath: string;
  absolutePath: string;
  size: number;
}

export interface TempImageAsset {
  name: string;
  absolutePath: string;
  size: number;
  mimeType: string;
}

export function markdownAssetDir(markdownPath: string): string {
  return path.join(path.dirname(markdownPath), 'assets', 'images');
}

export async function saveImageAsset(
  markdownPath: string,
  fileName: string,
  data: ArrayBuffer | Uint8Array,
  mimeType: string,
): Promise<ImageAsset> {
  const assetDir = markdownAssetDir(markdownPath);
  const preferredName = fileName || `pasted-image${imageExtensionFromMime(mimeType)}`;
  const targetPath = path.join(assetDir, uniqueAssetName(preferredName));
  await fs.mkdir(assetDir, { recursive: true });
  await fs.writeFile(targetPath, data instanceof ArrayBuffer ? Buffer.from(new Uint8Array(data)) : Buffer.from(data));
  const stat = await fs.stat(targetPath);
  return {
    name: path.basename(targetPath),
    relativePath: relativeMarkdownPath(markdownPath, targetPath),
    absolutePath: targetPath,
    size: stat.size,
  };
}

export async function downloadImageAsset(markdownPath: string, sourceUrl: string): Promise<ImageAsset> {
  const source = sourceUrl.trim();
  let mimeType = '';
  let data: Buffer;
  let sourceName = 'clipboard-image';

  if (/^data:/i.test(source)) {
    if (source.length > maxDownloadedImageBytes * 3 + 1024) {
      throw new Error('Clipboard image exceeds the 20 MB limit.');
    }
    const commaIndex = source.indexOf(',');
    if (commaIndex < 0) {
      throw new Error('Clipboard image data is invalid.');
    }
    const metadata = source.slice(5, commaIndex).split(';');
    mimeType = metadata[0]?.toLowerCase() ?? '';
    if (!imageAssetMimeTypes.has(mimeType)) {
      throw new Error('Clipboard data does not contain a supported image.');
    }
    const payload = source.slice(commaIndex + 1);
    if (metadata.slice(1).some((value) => value.toLowerCase() === 'base64')) {
      data = Buffer.from(payload, 'base64');
    } else {
      const bytes: number[] = [];
      for (let index = 0; index < payload.length; index += 1) {
        if (payload[index] === '%') {
          const byte = Number.parseInt(payload.slice(index + 1, index + 3), 16);
          if (!Number.isFinite(byte)) {
            throw new Error('Clipboard image data is invalid.');
          }
          bytes.push(byte);
          index += 2;
        } else {
          const character = String.fromCodePoint(payload.codePointAt(index) ?? 0);
          for (const byte of Buffer.from(character)) {
            bytes.push(byte);
          }
          index += character.length - 1;
        }
      }
      data = Buffer.from(bytes);
    }
    if (data.byteLength > maxDownloadedImageBytes) {
      throw new Error('Clipboard image exceeds the 20 MB limit.');
    }
  } else {
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      throw new Error('Image URL is invalid.');
    }
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('Only HTTP and HTTPS images can be downloaded.');
    }
    if (url.username || url.password) {
      throw new Error('Image URLs cannot contain credentials.');
    }
    try {
      sourceName = path.basename(decodeURIComponent(url.pathname)) || sourceName;
    } catch {
      sourceName = path.basename(url.pathname) || sourceName;
    }

    const signal = AbortSignal.timeout(20_000);
    let response: Response;
    let redirectCount = 0;
    while (true) {
      response = await net.fetch(url.toString(), {
        credentials: 'include',
        redirect: 'manual',
        signal,
      });
      if (response.status < 300 || response.status >= 400) {
        break;
      }
      const location = response.headers.get('location');
      if (!location || redirectCount >= 5) {
        throw new Error('Image download exceeded the redirect limit.');
      }
      await response.body?.cancel();
      url = new URL(location, url);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Image redirect URL is not supported.');
      }
      redirectCount += 1;
    }
    if (!response.ok) {
      throw new Error(`Image download failed with status ${response.status}.`);
    }
    mimeType = (response.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
    if (!imageAssetMimeTypes.has(mimeType)) {
      throw new Error('The downloaded file is not a supported image.');
    }
    const contentLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > maxDownloadedImageBytes) {
      throw new Error('Downloaded image exceeds the 20 MB limit.');
    }
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('Image download returned no data.');
    }
    const chunks: Buffer[] = [];
    let byteLength = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      byteLength += value.byteLength;
      if (byteLength > maxDownloadedImageBytes) {
        await reader.cancel();
        throw new Error('Downloaded image exceeds the 20 MB limit.');
      }
      chunks.push(Buffer.from(value));
    }
    data = Buffer.concat(chunks, byteLength);
  }

  if (data.byteLength === 0) {
    throw new Error('Image download returned no data.');
  }

  const baseName = path.basename(sourceName, path.extname(sourceName)) || 'clipboard-image';
  const fileName = `${baseName}${imageExtensionFromMime(mimeType)}`;
  return saveImageAsset(markdownPath, fileName, data, mimeType);
}

export async function saveTempImageAsset(fileName: string, data: ArrayBuffer | Uint8Array, mimeType: string): Promise<TempImageAsset> {
  const targetPath = await uniqueTempImagePath(fileName, mimeType);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(targetPath, data instanceof ArrayBuffer ? Buffer.from(new Uint8Array(data)) : Buffer.from(data));
  const stat = await fs.stat(targetPath);
  return {
    name: path.basename(targetPath),
    absolutePath: targetPath,
    size: stat.size,
    mimeType: mimeType || imageMimeTypes.get(path.extname(targetPath).toLowerCase()) || 'image/png',
  };
}

export async function listImageAssets(markdownPath: string): Promise<ImageAsset[]> {
  const assetDir = markdownAssetDir(markdownPath);
  try {
    const entries = await fs.readdir(assetDir, { withFileTypes: true });
    const assets = await Promise.all(entries
      .filter((entry) => entry.isFile() && imageAssetExtensions.has(path.extname(entry.name).toLowerCase()))
      .map(async (entry) => {
        const absolutePath = path.join(assetDir, entry.name);
        const stat = await fs.stat(absolutePath);
        return {
          name: entry.name,
          relativePath: relativeMarkdownPath(markdownPath, absolutePath),
          absolutePath,
          size: stat.size,
        };
      }));
    return assets.sort((first, second) => first.name.localeCompare(second.name));
  } catch {
    return [];
  }
}
