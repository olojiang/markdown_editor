<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const POPOVER_GAP = 6;
const POPOVER_MARGIN = 12;
const POPOVER_WIDTH = 248;
const POPOVER_MAX_HEIGHT = 320;

const props = defineProps<{
  assets: ImageAsset[];
  markdownPath: string;
  modelValue: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [relativePath: string];
}>();

const open = ref(false);
const pickerRef = ref<HTMLDivElement | null>(null);
const triggerRef = ref<HTMLButtonElement | null>(null);
const popoverRef = ref<HTMLDivElement | null>(null);
const optionsRef = ref<HTMLDivElement | null>(null);
const popoverStyle = ref<Record<string, string>>({});

const selectedAsset = computed(() => props.assets.find((asset) => asset.relativePath === props.modelValue));

function previewUrl(asset: ImageAsset): string {
  return window.markdownBridge?.assetUrl(props.markdownPath, asset.relativePath) ?? '';
}

function updatePosition(): void {
  const trigger = triggerRef.value;
  if (!trigger) {
    return;
  }
  const rect = trigger.getBoundingClientRect();
  const width = popoverRef.value?.offsetWidth || POPOVER_WIDTH;
  const maxLeft = Math.max(POPOVER_MARGIN, window.innerWidth - width - POPOVER_MARGIN);
  const left = Math.min(Math.max(POPOVER_MARGIN, rect.right - width), maxLeft);
  const top = rect.bottom + POPOVER_GAP;
  const availableHeight = window.innerHeight - top - POPOVER_MARGIN;
  popoverStyle.value = {
    left: `${Math.round(left)}px`,
    maxHeight: `${Math.max(120, Math.min(POPOVER_MAX_HEIGHT, availableHeight))}px`,
    top: `${Math.round(top)}px`,
  };
}

function toggleDropdown(): void {
  open.value = !open.value;
}

function selectAsset(asset: ImageAsset): void {
  emit('update:modelValue', asset.relativePath);
  open.value = false;
}

watch(open, async (isOpen) => {
  if (!isOpen) {
    return;
  }
  await nextTick();
  updatePosition();
  optionsRef.value?.querySelector<HTMLElement>('.asset-thumb.active')
    ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
});

function isInsidePicker(target: EventTarget | null): boolean {
  return target instanceof Node
    && Boolean(pickerRef.value?.contains(target) || popoverRef.value?.contains(target));
}

function onDocumentPointerDown(event: Event): void {
  if (open.value && !isInsidePicker(event.target)) {
    open.value = false;
  }
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) {
    open.value = false;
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
  <div v-if="assets.length" ref="pickerRef" class="asset-picker">
    <button
      ref="triggerRef"
      data-testid="asset-picker-trigger"
      class="asset-picker-trigger"
      type="button"
      :title="selectedAsset?.name ?? '图片资源'"
      aria-label="选择图片资源"
      aria-haspopup="listbox"
      :aria-expanded="open"
      @click="toggleDropdown"
    >
      <span class="asset-picker-preview">
        <img v-if="selectedAsset" :src="previewUrl(selectedAsset)" :alt="selectedAsset.name" draggable="false" />
        <svg v-else aria-hidden="true" viewBox="0 0 24 24"><path d="M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5" /></svg>
      </span>
      <svg class="asset-picker-chevron" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <Teleport to="body">
      <div v-if="open" ref="popoverRef" class="asset-picker-popover" :style="popoverStyle">
        <div
          ref="optionsRef"
          class="asset-picker-options"
          data-testid="asset-list"
          role="listbox"
          aria-label="当前文档图片资源"
        >
          <button
            v-for="asset in assets"
            :key="asset.relativePath"
            class="asset-thumb"
            type="button"
            role="option"
            :class="{ active: modelValue === asset.relativePath }"
            :title="asset.name"
            :aria-label="asset.name"
            :aria-selected="modelValue === asset.relativePath"
            :data-asset-path="asset.relativePath"
            @click="selectAsset(asset)"
          >
            <img :src="previewUrl(asset)" :alt="asset.name" loading="lazy" draggable="false" />
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>
