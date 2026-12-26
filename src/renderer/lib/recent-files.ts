import { normalizeRecentFiles } from './session';

export interface RecentFileOption {
  path: string;
  label: string;
}

export function recentFileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}

export function recentFileDirectory(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const slashIndex = normalized.lastIndexOf('/');
  if (slashIndex < 0) {
    return '';
  }
  if (slashIndex === 0) {
    return '/';
  }
  return normalized.slice(0, slashIndex);
}

export function recentFileParentName(filePath: string): string {
  const directory = recentFileDirectory(filePath);
  if (!directory) {
    return '.';
  }
  if (directory === '/') {
    return '/';
  }
  return directory.split('/').filter(Boolean).at(-1) ?? directory;
}

export function buildRecentFileOptions(filePaths: string[]): RecentFileOption[] {
  const paths = normalizeRecentFiles(filePaths);
  const nameCounts = new Map<string, number>();
  paths.forEach((filePath) => {
    const key = recentFileName(filePath).toLocaleLowerCase();
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  });

  const candidateLabels = paths.map((filePath) => {
    const name = recentFileName(filePath);
    if ((nameCounts.get(name.toLocaleLowerCase()) ?? 0) <= 1) {
      return name;
    }
    return `${name} (${recentFileParentName(filePath)})`;
  });
  const labelCounts = new Map<string, number>();
  candidateLabels.forEach((label) => {
    const key = label.toLocaleLowerCase();
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
  });

  return paths.map((filePath, index) => {
    const candidateLabel = candidateLabels[index];
    const label = (labelCounts.get(candidateLabel.toLocaleLowerCase()) ?? 0) > 1
      ? `${recentFileName(filePath)} (${recentFileDirectory(filePath) || filePath})`
      : candidateLabel;
    return { path: filePath, label };
  });
}

export function recentFileDuplicateBasenameGroups(filePaths: string[]): { name: string; paths: string[] }[] {
  const groups = new Map<string, { name: string; paths: string[] }>();
  normalizeRecentFiles(filePaths).forEach((filePath) => {
    const name = recentFileName(filePath);
    const key = name.toLocaleLowerCase();
    const group = groups.get(key) ?? { name, paths: [] };
    group.paths.push(filePath);
    groups.set(key, group);
  });
  return Array.from(groups.values()).filter((group) => group.paths.length > 1);
}
