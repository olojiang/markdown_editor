<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { computeAnchoredPopoverStyle, type AnchoredPopoverStyle } from '@/renderer/lib/popover-position';

type HeadingLevel = 0 | 1 | 2 | 3 | 4;

interface HeadingOption {
  label: string;
  level: HeadingLevel;
}

const HEADING_OPTIONS: HeadingOption[] = [
  { label: '正文', level: 0 },
  { label: 'H1', level: 1 },
  { label: 'H2', level: 2 },
  { label: 'H3', level: 3 },
  { label: 'H4', level: 4 },
];
const MENU_WIDTH = 208;

const props = defineProps<{
  altModifier: string;
  modelValue: HeadingLevel;
  shortcutModifier: string;
}>();

const emit = defineEmits<{
  select: [level: HeadingLevel];
}>();

const open = ref(false);
const wrapperRef = ref<HTMLDivElement | null>(null);
const triggerRef = ref<HTMLButtonElement | null>(null);
const menuRef = ref<HTMLDivElement | null>(null);
const menuStyle = ref<AnchoredPopoverStyle | null>(null);

const selectedLabel = computed(
  () => HEADING_OPTIONS.find((option) => option.level === props.modelValue)?.label ?? '正文',
);
const triggerTitle = computed(
  () => `标题级别 (${props.shortcutModifier}+${props.altModifier}+0~4)，当前 ${selectedLabel.value}`,
);

function shortcutFor(level: HeadingLevel): string {
  return `${props.shortcutModifier}+${props.altModifier}+${level}`;
}

function updatePosition(): void {
  const trigger = triggerRef.value;
  if (!trigger) {
    return;
  }
  menuStyle.value = computeAnchoredPopoverStyle(
    trigger.getBoundingClientRect(),
    { height: window.innerHeight, width: window.innerWidth },
    { align: 'start', width: menuRef.value?.offsetWidth || MENU_WIDTH },
  );
}

function toggleMenu(): void {
  open.value = !open.value;
}

function closeMenu(restoreFocus = false): void {
  open.value = false;
  if (restoreFocus) {
    triggerRef.value?.focus();
  }
}

function optionButtons(): HTMLButtonElement[] {
  return Array.from(menuRef.value?.querySelectorAll<HTMLButtonElement>('.heading-option') ?? []);
}

function focusOption(level: HeadingLevel = props.modelValue): void {
  const buttons = optionButtons();
  const target = buttons.find((button) => Number(button.dataset.headingOption) === level) ?? buttons[0];
  target?.focus();
}

function selectOption(level: HeadingLevel): void {
  emit('select', level);
  closeMenu();
}

function onTriggerKeyDown(event: KeyboardEvent): void {
  if (!open.value) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      open.value = true;
      void nextTick(() => focusOption());
    }
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    void nextTick(() => focusOption());
  } else if (event.key === 'Escape') {
    closeMenu();
  }
}

function moveOptionFocus(offset: number): void {
  const buttons = optionButtons();
  if (!buttons.length) {
    return;
  }
  const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next = (current + offset + buttons.length) % buttons.length;
  buttons[next].focus();
}

function onMenuKeyDown(event: KeyboardEvent): void {
  const buttons = optionButtons();
  if (event.key === 'Escape') {
    event.preventDefault();
    closeMenu(true);
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveOptionFocus(1);
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveOptionFocus(-1);
  } else if (event.key === 'Home') {
    event.preventDefault();
    buttons[0]?.focus();
  } else if (event.key === 'End') {
    event.preventDefault();
    buttons[buttons.length - 1]?.focus();
  }
}

watch(open, async (isOpen) => {
  if (!isOpen) {
    return;
  }
  await nextTick();
  updatePosition();
});

function isInsideDropdown(target: EventTarget | null): boolean {
  return target instanceof Node
    && Boolean(wrapperRef.value?.contains(target) || menuRef.value?.contains(target));
}

function onDocumentPointerDown(event: Event): void {
  if (open.value && !isInsideDropdown(event.target)) {
    open.value = false;
  }
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) {
    closeMenu(menuRef.value?.contains(document.activeElement) ?? false);
  }
}

function onWindowResize(): void {
  if (open.value) {
    updatePosition();
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeyDown);
  window.addEventListener('resize', onWindowResize);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  document.removeEventListener('keydown', onDocumentKeyDown);
  window.removeEventListener('resize', onWindowResize);
});
</script>

<template>
  <div ref="wrapperRef" class="heading-dropdown">
    <button
      ref="triggerRef"
      data-testid="heading-dropdown-trigger"
      class="icon-button heading-dropdown-trigger"
      :class="{ active: modelValue > 0 }"
      type="button"
      :title="triggerTitle"
      :aria-label="`标题级别，当前 ${selectedLabel}`"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggleMenu"
      @keydown="onTriggerKeyDown"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 12h12 M6 4v16 M18 4v16" /></svg>
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        ref="menuRef"
        class="heading-dropdown-menu"
        data-testid="heading-dropdown-menu"
        role="menu"
        aria-label="标题级别"
        :style="menuStyle ?? undefined"
        @keydown="onMenuKeyDown"
      >
        <button
          v-for="option in HEADING_OPTIONS"
          :key="option.level"
          class="heading-option"
          :class="{ active: option.level === modelValue }"
          type="button"
          role="menuitemradio"
          :aria-checked="option.level === modelValue"
          :data-testid="`heading-option-${option.level}`"
          :data-heading-option="option.level"
          @click="selectOption(option.level)"
        >
          <svg v-if="option.level === modelValue" class="heading-option-check" aria-hidden="true" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6" /></svg>
          <span v-else class="heading-option-check-placeholder" aria-hidden="true" />
          <span class="heading-option-label">{{ option.label }}</span>
          <kbd class="heading-option-shortcut">{{ shortcutFor(option.level) }}</kbd>
        </button>
      </div>
    </Teleport>
  </div>
</template>
