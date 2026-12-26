<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';

const props = defineProps<{
  assets: ImageAsset[];
  markdownPath: string;
  modelValue: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [relativePath: string];
}>();

const stripRef = ref<HTMLDivElement | null>(null);

function previewUrl(asset: ImageAsset): string {
  return window.markdownBridge?.assetUrl(props.markdownPath, asset.relativePath) ?? '';
}

function selectAsset(asset: ImageAsset): void {
  emit('update:modelValue', asset.relativePath);
}

watch(
  () => props.modelValue,
  async () => {
    await nextTick();
    stripRef.value?.querySelector<HTMLElement>('.asset-thumb.active')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  },
);
</script>

<template>
  <div
    v-if="assets.length"
    ref="stripRef"
    class="asset-thumbnails"
    data-testid="asset-list"
    role="group"
    aria-label="当前文档图片资源"
  >
    <button
      v-for="asset in assets"
      :key="asset.relativePath"
      class="asset-thumb"
      type="button"
      :class="{ active: modelValue === asset.relativePath }"
      :title="asset.name"
      :aria-label="asset.name"
      :aria-pressed="modelValue === asset.relativePath"
      :data-asset-path="asset.relativePath"
      @click="selectAsset(asset)"
    >
      <img :src="previewUrl(asset)" :alt="asset.name" loading="lazy" draggable="false" />
    </button>
  </div>
</template>
