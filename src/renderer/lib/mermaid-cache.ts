export interface MermaidSvgCache {
  readonly size: number;
  get(key: string): string | undefined;
  set(key: string, svg: string): void;
  clear(): void;
}

export function mermaidCacheKey(theme: string, index: number, source: string): string {
  return `${theme}\u0000${index}\u0000${source}`;
}

export function createMermaidSvgCache(maxEntries = 80): MermaidSvgCache {
  const entries = new Map<string, string>();

  return {
    get size() {
      return entries.size;
    },
    get(key) {
      const value = entries.get(key);
      if (value === undefined) {
        return undefined;
      }
      entries.delete(key);
      entries.set(key, value);
      return value;
    },
    set(key, svg) {
      entries.delete(key);
      entries.set(key, svg);
      while (entries.size > maxEntries) {
        const oldestKey = entries.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        entries.delete(oldestKey);
      }
    },
    clear() {
      entries.clear();
    },
  };
}
