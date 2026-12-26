export interface PreviewImageOptions {
  markdownPath?: string | null;
  resolveAssetUrl?: (markdownPath: string, sourcePath: string) => string;
}

export function enhanceMarkdownImage(image: HTMLImageElement): void {
  if (image.closest('.mermaid-panzoom, .markdown-image-frame')) {
    return;
  }

  if (!image.hasAttribute('loading')) {
    image.setAttribute('loading', 'lazy');
  }
  image.dataset.imageSrc = image.getAttribute('src') ?? '';
  image.dataset.imageTitle = image.getAttribute('alt') || '文档图片';
  image.classList.add('markdown-image');

  const frame = document.createElement('span');
  frame.className = 'markdown-image-frame';
  frame.dataset.imageSrc = image.dataset.imageSrc;
  frame.dataset.imageTitle = image.dataset.imageTitle;

  const actions = document.createElement('span');
  actions.className = 'markdown-image-actions';
  actions.setAttribute('aria-label', '图片操作');
  actions.innerHTML = [
    '<button class="icon-button" type="button" data-image-action="fullscreen" aria-label="查看图片" title="查看图片">⛶</button>',
    '<button class="icon-button" type="button" data-image-action="download" aria-label="下载图片" title="下载图片">↓</button>',
  ].join('');

  image.replaceWith(frame);
  frame.append(actions, image);
}

export function enhancePreviewImages(container: ParentNode, options: PreviewImageOptions = {}): void {
  container.querySelectorAll<HTMLImageElement>('img[src]').forEach((image) => {
    const sourcePath = image.getAttribute('src') ?? '';
    const shouldRewriteLocal = options.markdownPath
      && options.resolveAssetUrl
      && !/^(?:[a-z]+:|#|\/)/i.test(sourcePath);
    if (shouldRewriteLocal) {
      image.dataset.originalSrc = sourcePath;
      image.src = options.resolveAssetUrl!(options.markdownPath!, sourcePath);
    }
    enhanceMarkdownImage(image);
  });
}

export function rewriteLocalImageSources(html: string, options: PreviewImageOptions = {}): string {
  if (typeof document === 'undefined' || !/<img[\s>]/i.test(html)) {
    return html;
  }

  const template = document.createElement('template');
  template.innerHTML = html;
  enhancePreviewImages(template.content, options);
  return template.innerHTML;
}
