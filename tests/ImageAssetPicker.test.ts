import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import ImageAssetPicker from '@/renderer/components/ImageAssetPicker.vue';

const assets = [
  {
    name: 'diagram.png',
    relativePath: 'assets/images/diagram.png',
    absolutePath: '/docs/assets/images/diagram.png',
    size: 128,
  },
  {
    name: '1782313028712.webp',
    relativePath: 'assets/images/1782313028712.webp',
    absolutePath: '/docs/assets/images/1782313028712.webp',
    size: 512,
  },
];

function stubAssetUrl(): ReturnType<typeof vi.fn> {
  const assetUrl = vi.fn(
    (_markdownPath: string, relativePath: string) => `markdown-asset://local/?path=${encodeURIComponent(`/docs/${relativePath}`)}`,
  );
  window.markdownBridge = { assetUrl } as unknown as MarkdownBridge;
  return assetUrl;
}

describe('ImageAssetPicker', () => {
  afterEach(() => {
    window.markdownBridge = undefined;
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
  });

  it('renders thumbnail previews with filename tooltips instead of filename-only options', () => {
    const assetUrl = stubAssetUrl();
    const wrapper = mount(ImageAssetPicker, {
      props: { assets, markdownPath: '/docs/readme.md', modelValue: '' },
    });

    expect(wrapper.find('select').exists()).toBe(false);
    const thumbnails = wrapper.findAll('.asset-thumb');
    expect(thumbnails).toHaveLength(2);
    expect(thumbnails[0].attributes('title')).toBe('diagram.png');
    expect(thumbnails[0].attributes('aria-label')).toBe('diagram.png');
    expect(thumbnails[0].text()).toBe('');
    expect(thumbnails[0].find('img').attributes('src')).toBe(
      `markdown-asset://local/?path=${encodeURIComponent('/docs/assets/images/diagram.png')}`,
    );
    expect(thumbnails[1].attributes('title')).toBe('1782313028712.webp');
    expect(assetUrl).toHaveBeenCalledWith('/docs/readme.md', 'assets/images/diagram.png');
    expect(assetUrl).toHaveBeenCalledWith('/docs/readme.md', 'assets/images/1782313028712.webp');
  });

  it('marks the selected preview and emits selection changes on click', async () => {
    stubAssetUrl();
    const wrapper = mount(ImageAssetPicker, {
      props: { assets, markdownPath: '/docs/readme.md', modelValue: 'assets/images/diagram.png' },
    });

    const thumbnails = wrapper.findAll('.asset-thumb');
    expect(thumbnails[0].classes()).toContain('active');
    expect(thumbnails[0].attributes('aria-pressed')).toBe('true');
    expect(thumbnails[1].attributes('aria-pressed')).toBe('false');

    await thumbnails[1].trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['assets/images/1782313028712.webp']]);
  });

  it('scrolls the active thumbnail into view when the selection changes', async () => {
    stubAssetUrl();
    const wrapper = mount(ImageAssetPicker, {
      props: { assets, markdownPath: '/docs/readme.md', modelValue: 'assets/images/diagram.png' },
    });
    await wrapper.setProps({ modelValue: 'assets/images/1782313028712.webp' });
    await nextTick();
    await nextTick();

    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when the document has no image assets', () => {
    stubAssetUrl();
    const wrapper = mount(ImageAssetPicker, {
      props: { assets: [], markdownPath: '/docs/readme.md', modelValue: '' },
    });

    expect(wrapper.find('[data-testid="asset-list"]').exists()).toBe(false);
  });
});
