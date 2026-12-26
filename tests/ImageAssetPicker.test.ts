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

function mountPicker(modelValue = 'assets/images/diagram.png') {
  return mount(ImageAssetPicker, {
    attachTo: document.body,
    props: { assets, markdownPath: '/docs/readme.md', modelValue },
  });
}

describe('ImageAssetPicker', () => {
  afterEach(() => {
    window.markdownBridge = undefined;
    document.body.innerHTML = '';
    vi.mocked(Element.prototype.scrollIntoView).mockClear();
  });

  it('shows the selected asset preview in a compact trigger with a filename tooltip', () => {
    const assetUrl = stubAssetUrl();
    const wrapper = mountPicker();

    const trigger = wrapper.find('[data-testid="asset-picker-trigger"]');
    expect(trigger.exists()).toBe(true);
    expect(trigger.attributes('title')).toBe('diagram.png');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(trigger.find('img').attributes('src')).toBe(
      `markdown-asset://local/?path=${encodeURIComponent('/docs/assets/images/diagram.png')}`,
    );
    expect(wrapper.find('[data-testid="asset-list"]').exists()).toBe(false);
    expect(wrapper.find('select').exists()).toBe(false);
    expect(assetUrl).toHaveBeenCalledWith('/docs/readme.md', 'assets/images/diagram.png');
  });

  it('opens a dropdown with thumbnail previews and filename tooltips', async () => {
    const assetUrl = stubAssetUrl();
    const wrapper = mountPicker();

    await wrapper.find('[data-testid="asset-picker-trigger"]').trigger('click');

    expect(wrapper.find('[data-testid="asset-picker-trigger"]').attributes('aria-expanded')).toBe('true');
    const options = wrapper.findAll('[data-testid="asset-list"] .asset-thumb');
    expect(options).toHaveLength(2);
    expect(options[0].attributes('title')).toBe('diagram.png');
    expect(options[0].attributes('aria-label')).toBe('diagram.png');
    expect(options[0].text()).toBe('');
    expect(options[0].find('img').attributes('src')).toBe(
      `markdown-asset://local/?path=${encodeURIComponent('/docs/assets/images/diagram.png')}`,
    );
    expect(options[1].attributes('title')).toBe('1782313028712.webp');
    expect(assetUrl).toHaveBeenCalledWith('/docs/readme.md', 'assets/images/1782313028712.webp');
  });

  it('marks the selected preview and emits selection changes then closes the dropdown', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();
    await wrapper.find('[data-testid="asset-picker-trigger"]').trigger('click');

    const options = wrapper.findAll('[data-testid="asset-list"] .asset-thumb');
    expect(options[0].attributes('aria-selected')).toBe('true');
    expect(options[0].classes()).toContain('active');
    expect(options[1].attributes('aria-selected')).toBe('false');

    await options[1].trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['assets/images/1782313028712.webp']]);
    expect(wrapper.find('[data-testid="asset-list"]').exists()).toBe(false);
  });

  it('closes the dropdown on Escape or an outside pointer press', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();
    const trigger = wrapper.find('[data-testid="asset-picker-trigger"]');

    await trigger.trigger('click');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(wrapper.find('[data-testid="asset-list"]').exists()).toBe(false);

    await trigger.trigger('click');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(wrapper.find('[data-testid="asset-list"]').exists()).toBe(false);
  });

  it('scrolls the active option into view when the dropdown opens', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();

    await wrapper.find('[data-testid="asset-picker-trigger"]').trigger('click');
    await nextTick();

    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when the document has no image assets', () => {
    stubAssetUrl();
    const wrapper = mount(ImageAssetPicker, {
      props: { assets: [], markdownPath: '/docs/readme.md', modelValue: '' },
    });

    expect(wrapper.find('[data-testid="asset-picker-trigger"]').exists()).toBe(false);
  });
});
