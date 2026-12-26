<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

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
const optionsRef = ref<HTMLDivElement | null>(null);

const selectedAsset = computed(() => props.assets.find((asset) => asset.relativePath === props.modelValue));

function previewUrl(asset: ImageAsset): string {
  return window.markdownBridge?.assetUrl(props.markdownPath, asset.relativePath) ?? '';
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
  optionsRef.value?.querySelector<HTMLElement>('.asset-thumb.active')
    ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
});

function onDocumentPointerDown(event: Event): void {
  if (!open.value || !(event.target instanceof Node) || pickerRef.value?.contains(event.target)) {
    return;
  }
  open.value = false;
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && open.value) {
    open.value = false;
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown);
  document.addEventListener('keydown', onDocumentKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown);
  document.removeEventListener('keydown', onDocumentKeyDown);
});
</script>

<template>
  <div v-if="assets.length" ref="pickerRef" class="asset-picker">
    <button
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
    <div v-if="open" class="asset-picker-popover" @click.stop>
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
  </div>
</template>
