import { createShellTokenReader } from './shell-token';
import { imageMimeTypes } from './image-assets';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface CloudImageUploadRequest {
  filePath: string;
  appId: string;
  subDir: string;
  linkName?: string;
}

export interface CloudImageUploadResult {
  url: string;
  path: string;
  uploadedName: string;
  localPath: string;
}

const cloudUploadBaseUrl = 'https://test.sheepwall.com/fe-dash/api/oss/aliyun/resource';

export function sanitizeCloudFileName(fileName: string): string {
  const extension = path.extname(fileName).toLowerCase();
  const base = path.basename(fileName, extension)
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'image';
  return `${base}${extension}`;
}

export function uploadFileName(payload: CloudImageUploadRequest): string {
  const originalName = path.basename(payload.filePath);
  const originalExtension = path.extname(originalName).toLowerCase();
  const requestedName = payload.linkName?.trim();
  if (!requestedName) {
    return originalName;
  }

  const requestedExtension = path.extname(requestedName).toLowerCase();
  return sanitizeCloudFileName(requestedExtension ? requestedName : `${requestedName}${originalExtension || '.png'}`);
}

export function normalizeCloudAppId(appId: string): string {
  const normalized = appId.trim();
  if (!/^[\w.-]+$/.test(normalized)) {
    throw new Error('appId 只能包含字母、数字、点、下划线和连字符。');
  }
  return normalized;
}

export function normalizeCloudSubDir(subDir: string): string {
  const normalized = subDir.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.some((part) => part === '.' || part === '..')) {
    throw new Error('subDir 不能包含 . 或 .. 路径片段。');
  }
  return parts.join('/');
}

export function cloudResourcePath(appId: string, subDir: string, fileName: string): string {
  return ['apps', appId, subDir, fileName].filter(Boolean).join('/');
}

const shellTokenReader = createShellTokenReader();

export function readPfSessionTokenFromShell(): Promise<string | null> {
  return shellTokenReader.readFromShell();
}

export async function pfSessionToken(): Promise<string | null> {
  return process.env.PF_SESSION_TOKEN?.trim() || readPfSessionTokenFromShell();
}

export async function bearerAuthorizationHeader(): Promise<string> {
  const token = await pfSessionToken();
  if (!token) {
    throw new Error('缺少 PF_SESSION_TOKEN 环境变量，且无法从 shell 配置读取，无法上传云端图片。');
  }
  return token.toLowerCase().startsWith('bearer ') ? token : `Bearer ${token}`;
}

export function escapeMultipartHeader(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]/g, ' ');
}

function multipartUploadBody(fileName: string, mimeType: string, dir: string, fileData: Buffer): { body: Buffer; boundary: string } {
  const boundary = `----markdown-editor-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const chunks = [
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="dir"\r\n\r\n${dir}\r\n`),
    Buffer.from(
      `--${boundary}\r\n`
      + `Content-Disposition: form-data; name="files"; filename="${escapeMultipartHeader(fileName)}"\r\n`
      + `Content-Type: ${mimeType || 'application/octet-stream'}\r\n\r\n`,
    ),
    fileData,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ];
  return { body: Buffer.concat(chunks), boundary };
}

export async function readJsonResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`云端图片接口请求失败：${response.status} ${text.slice(0, 300)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export function extractUrlFromJson(value: unknown): string | null {
  if (typeof value === 'string') {
    return /^https?:\/\//i.test(value) ? value : null;
  }
  if (!value || typeof value !== 'object') {
    return null;
  }

  const record = value as Record<string, unknown>;
  for (const key of ['url', 'cdnUrl', 'ossUrl', 'resourceUrl', 'fileUrl', 'downloadUrl']) {
    const found = extractUrlFromJson(record[key]);
    if (found) {
      return found;
    }
  }
  for (const item of Object.values(record)) {
    const found = extractUrlFromJson(item);
    if (found) {
      return found;
    }
  }
  return null;
}

export async function uploadCloudImage(payload: CloudImageUploadRequest): Promise<CloudImageUploadResult> {
  const appId = normalizeCloudAppId(payload.appId);
  const subDir = normalizeCloudSubDir(payload.subDir);
  const filePath = path.resolve(payload.filePath);
  const fileName = uploadFileName({ ...payload, filePath });
  const extension = path.extname(fileName).toLowerCase();
  const mimeType = imageMimeTypes.get(extension) ?? 'application/octet-stream';
  const resourcePath = cloudResourcePath(appId, subDir, fileName);
  const { body, boundary } = multipartUploadBody(fileName, mimeType, `/${path.posix.dirname(resourcePath)}`, await fs.readFile(filePath));
  const authorization = await bearerAuthorizationHeader();

  await readJsonResponse(await fetch(`${cloudUploadBaseUrl}/upload`, {
    method: 'POST',
    headers: {
      authorization,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    body: new Uint8Array(body),
  }));

  const detailUrl = new URL(`${cloudUploadBaseUrl}/detail`);
  detailUrl.searchParams.set('path', resourcePath);
  const detail = await readJsonResponse(await fetch(detailUrl, {
    headers: { authorization },
  }));
  const url = extractUrlFromJson(detail);
  if (!url) {
    throw new Error('上传成功，但资源详情接口没有返回可用图片链接。');
  }

  return {
    url,
    path: resourcePath,
    uploadedName: fileName,
    localPath: filePath,
  };
}

