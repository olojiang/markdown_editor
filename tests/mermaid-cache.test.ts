import { describe, expect, it } from 'vitest';
import { createMermaidSvgCache, mermaidCacheKey } from '@/renderer/lib/mermaid-cache';

describe('mermaid svg cache', () => {
  it('builds cache keys that distinguish theme, diagram index, and source', () => {
    const base = mermaidCacheKey('light', 0, 'graph TD\nA-->B');

    expect(base).not.toBe(mermaidCacheKey('dark', 0, 'graph TD\nA-->B'));
    expect(base).not.toBe(mermaidCacheKey('light', 1, 'graph TD\nA-->B'));
    expect(base).not.toBe(mermaidCacheKey('light', 0, 'graph TD\nA-->C'));
  });

  it('returns cached svg for matching keys and evicts the oldest entry', () => {
    const cache = createMermaidSvgCache(2);
    cache.set('a', '<svg>a</svg>');
    cache.set('b', '<svg>b</svg>');
    expect(cache.get('missing')).toBeUndefined();

    cache.set('c', '<svg>c</svg>');
    expect(cache.size).toBe(2);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBe('<svg>b</svg>');
    expect(cache.get('c')).toBe('<svg>c</svg>');
  });

  it('refreshes recency on read and overwrites without growing', () => {
    const cache = createMermaidSvgCache(2);
    cache.set('a', '<svg>a</svg>');
    cache.set('b', '<svg>b</svg>');
    cache.get('a');
    cache.set('c', '<svg>c</svg>');

    expect(cache.get('a')).toBe('<svg>a</svg>');
    expect(cache.get('b')).toBeUndefined();

    cache.set('a', '<svg>a2</svg>');
    expect(cache.size).toBe(2);
    expect(cache.get('a')).toBe('<svg>a2</svg>');
  });

  it('can be cleared', () => {
    const cache = createMermaidSvgCache(2);
    cache.set('a', '<svg>a</svg>');
    cache.clear();
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(0);
  });
});
