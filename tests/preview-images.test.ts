import { describe, expect, it, vi } from 'vitest';
import { enhancePreviewImages, rewriteLocalImageSources } from '@/renderer/lib/preview-images';

describe('rewriteLocalImageSources', () => {
  it('returns HTML unchanged without touching the DOM when it has no images', () => {
    const createElement = vi.spyOn(document, 'createElement');
    const html = '<h1>Title</h1><p>No images here</p>';

    const result = rewriteLocalImageSources(html, { markdownPath: '/docs/readme.md', resolveAssetUrl: () => 'unused' });

    expect(result).toBe(html);
    expect(createElement).not.toHaveBeenCalled();
    createElement.mockRestore();
  });

  it('rewrites local image sources, preserves the original path, and adds preview actions', () => {
    const resolve = vi.fn((markdownPath: string, sourcePath: string) => `asset://${markdownPath}/${sourcePath}`);
    const html = rewriteLocalImageSources('<p><img src="images/a.png" alt="Diagram"></p>', {
      markdownPath: '/docs/readme.md',
      resolveAssetUrl: resolve,
    });

    expect(resolve).toHaveBeenCalledWith('/docs/readme.md', 'images/a.png');
    expect(html).toContain('class="markdown-image-frame"');
    expect(html).toContain('data-image-action="fullscreen"');
    expect(html).toContain('data-image-action="download"');
    expect(html).toContain('data-original-src="images/a.png"');
    expect(html).toContain('src="asset:///docs/readme.md/images/a.png"');
    expect(html).toContain('data-image-title="Diagram"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('class="markdown-image"');
  });

  it('does not rewrite remote, absolute, data, or anchor image sources', () => {
    const resolve = vi.fn();
    const html = rewriteLocalImageSources(
      '<img src="https://example.com/a.png"><img src="/abs.png"><img src="data:image/png;base64,AA"><img src="#frag">',
      { markdownPath: '/docs/readme.md', resolveAssetUrl: resolve },
    );

    expect(resolve).not.toHaveBeenCalled();
    expect(html).not.toContain('data-original-src');
    expect(html).toContain('src="https://example.com/a.png"');
    expect(html).toContain('<span class="markdown-image-frame"');
  });

  it('enhances images without asset resolution when no document path is available', () => {
    const html = rewriteLocalImageSources('<img src="images/a.png">', {});

    expect(html).toContain('src="images/a.png"');
    expect(html).not.toContain('data-original-src');
    expect(html).toContain('data-image-title="文档图片"');
    expect(html).toContain('class="markdown-image-frame"');
  });

  it('does not double-wrap images that are already inside an image frame', () => {
    const html = rewriteLocalImageSources(
      '<span class="markdown-image-frame"><img class="markdown-image" src="a.png"></span>',
      { markdownPath: '/docs/readme.md', resolveAssetUrl: (path, source) => `${path}/${source}` },
    );

    expect(html.match(/markdown-image-frame/g)).toHaveLength(1);
  });
});

describe('enhancePreviewImages', () => {
  it('rewrites local images in an existing container without reparsing html', () => {
    const container = document.createElement('div');
    container.innerHTML = '<p><img src="images/a.png" alt="Diagram"></p>';
    const resolve = vi.fn((markdownPath: string, sourcePath: string) => `asset://${markdownPath}/${sourcePath}`);

    enhancePreviewImages(container, {
      markdownPath: '/docs/readme.md',
      resolveAssetUrl: resolve,
    });

    const frame = container.querySelector('.markdown-image-frame');
    const image = container.querySelector<HTMLImageElement>('.markdown-image');
    expect(resolve).toHaveBeenCalledWith('/docs/readme.md', 'images/a.png');
    expect(frame).not.toBeNull();
    expect(image?.getAttribute('src')).toBe('asset:///docs/readme.md/images/a.png');
    expect(image?.dataset.originalSrc).toBe('images/a.png');
    expect(image?.getAttribute('loading')).toBe('lazy');
    expect(container.querySelector('[data-image-action="fullscreen"]')).not.toBeNull();
  });

  it('leaves remote and absolute sources unchanged while still adding preview actions', () => {
    const container = document.createElement('div');
    container.innerHTML = '<img src="https://example.com/a.png"><img src="/abs.png">';
    const resolve = vi.fn();

    enhancePreviewImages(container, {
      markdownPath: '/docs/readme.md',
      resolveAssetUrl: resolve,
    });

    expect(resolve).not.toHaveBeenCalled();
    expect(container.querySelectorAll('.markdown-image-frame')).toHaveLength(2);
    expect(container.querySelector<HTMLImageElement>('img[src^="https://"]')?.dataset.originalSrc).toBeUndefined();
  });
});
