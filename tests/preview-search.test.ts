import { describe, expect, it, vi } from 'vitest';
import { highlightPreviewSearch } from '@/renderer/lib/preview-search';

describe('preview search highlighting', () => {
  it('highlights every rendered match and marks only the active match', () => {
    const preview = document.createElement('article');
    preview.innerHTML = '<p>Server and server</p><p><strong>server</strong> room</p>';

    highlightPreviewSearch(preview, 'server', 1);

    expect(preview.querySelectorAll('.preview-search-match')).toHaveLength(3);
    expect(preview.querySelectorAll('.preview-search-match-active')).toHaveLength(1);
    expect(preview.querySelector('.preview-search-match-active')?.textContent).toBe('server');
  });

  it('clears prior marks before applying a new query', () => {
    const preview = document.createElement('article');
    preview.innerHTML = '<p>server side</p>';

    highlightPreviewSearch(preview, 'server', 0);
    highlightPreviewSearch(preview, 'side', null);

    expect(preview.querySelectorAll('.preview-search-match')).toHaveLength(1);
    expect(preview.querySelector('.preview-search-match')?.textContent).toBe('side');
    expect(preview.textContent).toBe('server side');
  });
});

describe('preview search fast paths', () => {
  it('skips DOM normalization and mark scans when nothing needs clearing', () => {
    const preview = document.createElement('article');
    preview.innerHTML = '<p>plain rendered text</p>';
    const normalize = vi.spyOn(preview, 'normalize');
    const querySelectorAll = vi.spyOn(preview, 'querySelectorAll');

    highlightPreviewSearch(preview, '');

    expect(normalize).not.toHaveBeenCalled();
    expect(querySelectorAll).not.toHaveBeenCalled();
  });

  it('still removes existing marks when the query becomes empty', () => {
    const preview = document.createElement('article');
    preview.innerHTML = '<p>server side</p>';
    highlightPreviewSearch(preview, 'server', 0);

    highlightPreviewSearch(preview, '');

    expect(preview.querySelector('.preview-search-match')).toBeNull();
    expect(preview.textContent).toBe('server side');
  });
});
