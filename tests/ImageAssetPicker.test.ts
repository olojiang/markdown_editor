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

let activeWrapper: ReturnType<typeof mount> | null = null;

function mountPicker(modelValue = 'assets/images/diagram.png') {
  activeWrapper = mount(ImageAssetPicker, {
    attachTo: document.body,
    props: { assets, markdownPath: '/docs/readme.md', modelValue },
  });
  return activeWrapper;
}

function findList(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[data-testid="asset-list"]');
}

function findOptions(): HTMLButtonElement[] {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('[data-testid="asset-list"] .asset-thumb'));
}

function findPopover(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('.asset-picker-popover');
}

describe('ImageAssetPicker', () => {
  afterEach(() => {
    activeWrapper?.unmount();
    activeWrapper = null;
    window.markdownBridge = undefined;
    document.body.innerHTML = '';
    vi.restoreAllMocks();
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
    expect(findList()).toBeNull();
    expect(wrapper.find('select').exists()).toBe(false);
    expect(assetUrl).toHaveBeenCalledWith('/docs/readme.md', 'assets/images/diagram.png');
  });

  it('teleports a dropdown with thumbnail previews and filename tooltips outside the toolbar', async () => {
    const assetUrl = stubAssetUrl();
    const wrapper = mountPicker();

    await wrapper.find('[data-testid="asset-picker-trigger"]').trigger('click');

    expect(wrapper.find('[data-testid="asset-picker-trigger"]').attributes('aria-expanded')).toBe('true');
    expect(findPopover()?.parentElement).toBe(document.body);
    const options = findOptions();
    expect(options).toHaveLength(2);
    expect(options[0].getAttribute('title')).toBe('diagram.png');
    expect(options[0].getAttribute('aria-label')).toBe('diagram.png');
    expect(options[0].textContent).toBe('');
    expect(options[0].querySelector('img')?.getAttribute('src')).toBe(
      `markdown-asset://local/?path=${encodeURIComponent('/docs/assets/images/diagram.png')}`,
    );
    expect(options[1].getAttribute('title')).toBe('1782313028712.webp');
    expect(assetUrl).toHaveBeenCalledWith('/docs/readme.md', 'assets/images/1782313028712.webp');
  });

  it('anchors the dropdown to the trigger within the viewport', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();
    const trigger = wrapper.find('[data-testid="asset-picker-trigger"]');
    trigger.element.getBoundingClientRect = vi.fn(() => ({
      bottom: 100,
      height: 34,
      left: 600,
      right: 760,
      top: 66,
      width: 160,
      x: 600,
      y: 66,
      toJSON: () => ({}),
    }));

    await trigger.trigger('click');

    const popover = findPopover();
    expect(popover?.style.left).toBe('512px');
    expect(popover?.style.top).toBe('106px');
  });

  it('clamps the dropdown inside the left viewport edge', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();
    const trigger = wrapper.find('[data-testid="asset-picker-trigger"]');
    trigger.element.getBoundingClientRect = vi.fn(() => ({
      bottom: 100,
      height: 34,
      left: 20,
      right: 100,
      top: 66,
      width: 80,
      x: 20,
      y: 66,
      toJSON: () => ({}),
    }));

    await trigger.trigger('click');

    expect(findPopover()?.style.left).toBe('12px');
  });

  it('marks the selected preview and emits selection changes then closes the dropdown', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();
    await wrapper.find('[data-testid="asset-picker-trigger"]').trigger('click');

    const options = findOptions();
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    expect(options[0].classList).toContain('active');
    expect(options[1].getAttribute('aria-selected')).toBe('false');

    options[1].click();
    await nextTick();
    expect(wrapper.emitted('update:modelValue')).toEqual([['assets/images/1782313028712.webp']]);
    expect(findList()).toBeNull();
  });

  it('closes the dropdown on Escape or an outside pointer press but not inside presses', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();
    const trigger = wrapper.find('[data-testid="asset-picker-trigger"]');

    await trigger.trigger('click');
    findPopover()?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(findList()).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(findList()).toBeNull();

    await trigger.trigger('click');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(findList()).toBeNull();
  });

  it('scrolls the active option into view when the dropdown opens', async () => {
    stubAssetUrl();
    const wrapper = mountPicker();

    await wrapper.find('[data-testid="asset-picker-trigger"]').trigger('click');
    await nextTick();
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
