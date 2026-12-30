<template>
  <div v-if="states.length > 0" class="message-assets">
    <div v-for="(state, index) in states" :key="index" class="asset-item">
      <img v-if="state.url" :src="state.url" class="asset-image" :alt="altOf(index)" />
      <div v-else class="asset-fallback">
        {{ state.status === "loading" ? `正在读取附件 #${index + 1}…` : `[附件 #${index + 1}] 无法读取` }}
      </div>
      <div v-if="state.url" class="asset-caption">{{ captionOf(index) }}</div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";

import { assetApi } from "../apis/index.js";
import { assetDataUrl, type AssetSectionView } from "../lib/formatting.js";

interface AssetState {
  status: "loading" | "ready" | "error";
  url?: string;
}

type CacheEntry = { mime: string; base64: string } | "error";

const props = defineProps<{ sections: AssetSectionView[] }>();

const cache = new Map<string, CacheEntry>();
const states = ref<AssetState[]>([]);
let generation = 0;

function stateOf(entry: CacheEntry): AssetState {
  return entry === "error"
    ? { status: "error" }
    : { status: "ready", url: assetDataUrl(entry.mime, entry.base64) };
}

function captionOf(index: number): string {
  const section = props.sections[index];
  if (section?.label) return section.label;
  if (section?.width !== undefined && section.height !== undefined) {
    return `${section.width} × ${section.height}`;
  }
  return `附件 #${index + 1}`;
}

function altOf(index: number): string {
  return captionOf(index);
}

watch(
  () => props.sections,
  (sections) => {
    const current = ++generation;
    states.value = sections.map((section) => {
      const cached = section.asset_id === "" ? undefined : cache.get(section.asset_id);
      return cached === undefined ? { status: "loading" } : stateOf(cached);
    });
    sections.forEach((section, index) => {
      if (section.asset_id === "" || cache.has(section.asset_id)) return;
      void assetApi
        .get(section.asset_id)
        .then((got) => {
          const entry: CacheEntry = { mime: got.mime, base64: got.base64 };
          cache.set(section.asset_id, entry);
          if (current !== generation) return;
          const next = [...states.value];
          next[index] = stateOf(entry);
          states.value = next;
        })
        .catch(() => {
          cache.set(section.asset_id, "error");
          if (current !== generation) return;
          const next = [...states.value];
          next[index] = { status: "error" };
          states.value = next;
        });
    });
  },
  { immediate: true },
);
</script>

<style lang="scss" scoped>
.message-assets {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}

.asset-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: 240px;
}

.asset-image {
  display: block;
  max-width: 240px;
  max-height: 240px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color);
  object-fit: contain;
  background: var(--el-fill-color-light);
}

.asset-fallback {
  padding: 6px 10px;
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.asset-caption {
  font-size: 11px;
  opacity: 0.75;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
