import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import HeadingDropdown from '@/renderer/components/HeadingDropdown.vue';

let activeWrapper: ReturnType<typeof mount> | null = null;

function mountDropdown(modelValue: 0 | 1 | 2 | 3 | 4 = 0) {
  activeWrapper = mount(HeadingDropdown, {
    attachTo: document.body,
    props: {
      altModifier: 'Opt',
      modelValue,
      shortcutModifier: 'Cmd',
    },
  });
  return activeWrapper;
}

function findMenu(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[data-testid="heading-dropdown-menu"]');
}

function findOptions(): HTMLButtonElement[] {
  return Array.from(document.body.querySelectorAll<HTMLButtonElement>('.heading-dropdown-menu .heading-option'));
}

describe('HeadingDropdown', () => {
  afterEach(() => {
    activeWrapper?.unmount();
    activeWrapper = null;
    document.body.innerHTML = '';
  });

  it('renders an icon trigger button with a shortcut hover tooltip', () => {
    const wrapper = mountDropdown(2);
    const trigger = wrapper.find('[data-testid="heading-dropdown-trigger"]');

    expect(trigger.exists()).toBe(true);
    expect(trigger.element.tagName).toBe('BUTTON');
    expect(trigger.classes()).toContain('icon-button');
    expect(trigger.attributes('title')).toContain('Cmd+Opt+0~4');
    expect(trigger.attributes('title')).toContain('H2');
    expect(trigger.attributes('aria-label')).toContain('H2');
    expect(trigger.attributes('aria-haspopup')).toBe('menu');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(wrapper.find('select').exists()).toBe(false);
    expect(findMenu()).toBeNull();
  });

  it('opens a teleported menu listing every heading option with its shortcut', async () => {
    const wrapper = mountDropdown(0);

    await wrapper.find('[data-testid="heading-dropdown-trigger"]').trigger('click');

    expect(wrapper.find('[data-testid="heading-dropdown-trigger"]').attributes('aria-expanded')).toBe('true');
    const menu = findMenu();
    expect(menu?.parentElement).toBe(document.body);
    expect(menu?.getAttribute('role')).toBe('menu');

    const options = findOptions();
    expect(options.map((option) => option.querySelector('.heading-option-label')?.textContent)).toEqual([
      '正文',
      'H1',
      'H2',
      'H3',
      'H4',
    ]);
    expect(options.map((option) => option.querySelector('kbd')?.textContent)).toEqual([
      'Cmd+Opt+0',
      'Cmd+Opt+1',
      'Cmd+Opt+2',
      'Cmd+Opt+3',
      'Cmd+Opt+4',
    ]);
  });

  it('marks the current heading option as checked and shows a check icon', async () => {
    const wrapper = mountDropdown(2);

    await wrapper.find('[data-testid="heading-dropdown-trigger"]').trigger('click');

    const options = findOptions();
    expect(options[0].getAttribute('aria-checked')).toBe('false');
    expect(options[2].getAttribute('aria-checked')).toBe('true');
    expect(options[2].classList).toContain('active');
    expect(options[2].querySelector('.heading-option-check')).not.toBeNull();
    expect(options[0].querySelector('.heading-option-check')).toBeNull();
  });

  it('anchors the menu below the trigger and clamps it inside the viewport', async () => {
    const wrapper = mountDropdown();
    const trigger = wrapper.find('[data-testid="heading-dropdown-trigger"]');
    trigger.element.getBoundingClientRect = vi.fn(() => ({
      bottom: 100,
      height: 34,
      left: 1000,
      right: 1034,
      top: 66,
      width: 34,
      x: 1000,
      y: 66,
      toJSON: () => ({}),
    }));

    await trigger.trigger('click');

    const menu = findMenu();
    expect(menu?.style.left).toBe('804px');
    expect(menu?.style.top).toBe('106px');
  });

  it('emits the selected heading level and closes the menu', async () => {
    const wrapper = mountDropdown(0);
    await wrapper.find('[data-testid="heading-dropdown-trigger"]').trigger('click');

    findOptions()[3].click();
    await nextTick();

    expect(wrapper.emitted('select')).toEqual([[3]]);
    expect(findMenu()).toBeNull();
    expect(wrapper.find('[data-testid="heading-dropdown-trigger"]').attributes('aria-expanded')).toBe('false');
  });

  it('closes on Escape or an outside pointer press but not inside presses', async () => {
    const wrapper = mountDropdown();
    const trigger = wrapper.find('[data-testid="heading-dropdown-trigger"]');

    await trigger.trigger('click');
    findMenu()?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(findMenu()).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(findMenu()).toBeNull();

    await trigger.trigger('click');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await nextTick();
    expect(findMenu()).toBeNull();
  });

  it('supports keyboard opening and arrow navigation between options', async () => {
    const wrapper = mountDropdown(2);
    const trigger = wrapper.find('[data-testid="heading-dropdown-trigger"]');

    await trigger.trigger('keydown', { key: 'ArrowDown' });
    await nextTick();
    await nextTick();

    expect(findMenu()).not.toBeNull();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('heading-option-2');

    const menu = findMenu()!;
    menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
    await nextTick();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('heading-option-3');

    menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Home' }));
    await nextTick();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('heading-option-0');

    menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' }));
    await nextTick();
    expect(document.activeElement?.getAttribute('data-testid')).toBe('heading-option-4');

    menu.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }));
    await nextTick();
    expect(findMenu()).toBeNull();
    expect(document.activeElement).toBe(trigger.element);
  });
});
