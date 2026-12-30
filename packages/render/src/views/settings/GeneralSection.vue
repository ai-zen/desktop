<template>
  <div class="general-section">
    <div class="section-actions">
      <el-button :loading="loading" @click="load">刷新</el-button>
    </div>

    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主，设置项读不到；连上后会自动带出来"
      :closable="false"
      show-icon
      class="notice"
    />

    <el-form v-else label-width="210px" @submit.prevent>
      <el-form-item v-for="row in rows" :key="row.key" :label="rowTitle(row)">
        <div class="row-control">
          <template v-if="row.type === 'boolean'">
            <el-switch :model-value="Boolean(row.value)" @change="write(row, $event)" />
          </template>
          <template v-else-if="choicesOf(row).length > 0">
            <el-select
              :model-value="row.value === null || row.value === undefined ? '' : String(row.value)"
              class="wide"
              @change="onSelectChange(row, $event)"
            >
              <el-option label="（未设置 / 回落）" value="" />
              <el-option
                v-for="choice in choicesOf(row)"
                :key="choice.value"
                :label="choice.label"
                :value="choice.value"
              />
            </el-select>
          </template>
          <template v-else-if="row.type === 'number'">
            <el-input-number
              :model-value="typeof row.value === 'number' ? row.value : Number(row.value) || 0"
              :min="row.range?.min"
              :max="row.range?.max"
              @change="write(row, $event)"
            />
          </template>
          <template v-else>
            <el-input
              :model-value="row.value === null || row.value === undefined ? '' : String(row.value)"
              @change="write(row, $event === '' ? null : $event)"
            />
          </template>
          <el-tag size="small" type="info">{{ layerLabel(row.layer) }}</el-tag>
          <el-button text size="small" @click="reset(row)">恢复默认</el-button>
        </div>
        <div v-if="row.title && row.title !== row.label" class="row-desc">{{ row.label }}</div>
      </el-form-item>
    </el-form>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import type { SettingRowWithLayer } from "@ai-zen/agents-sdk";

import { errorText } from "../../apis/host.js";
import { settingsApi } from "../../apis/index.js";
import { useUiStore } from "../../stores/ui.js";

const uiStore = useUiStore();
const rows = ref<SettingRowWithLayer[]>([]);
const loading = ref(false);
const unavailable = ref(false);

function rowTitle(row: SettingRowWithLayer): string {
  return row.title ?? row.label;
}

function layerLabel(layer: string): string {
  if (layer === "workspace") return "项目层";
  if (layer === "user") return "用户层";
  return "出厂";
}

function choicesOf(row: SettingRowWithLayer): { label: string; value: string }[] {
  if (row.values !== undefined && row.values.length > 0) {
    return row.values.map((value) => ({
      label: value === "" ? "（未设置）" : value,
      value,
    }));
  }
  if (row.choices === "agents") {
    return uiStore.agents.map((agent) => ({ label: agent.name, value: agent.id }));
  }
  if (row.choices === "models") {
    return uiStore.textModels.map((model) => ({ label: model.name || model.id, value: model.id }));
  }
  if (row.choices === "image_models") {
    return uiStore.imageModels.map((model) => ({
      label: model.name || model.id,
      value: model.id,
    }));
  }
  return [];
}

async function load() {
  loading.value = true;
  try {
    const result = await settingsApi.get();
    rows.value = result.settings;
    unavailable.value = false;
  } catch {
    rows.value = [];
    unavailable.value = true;
  } finally {
    loading.value = false;
  }
}

async function write(row: SettingRowWithLayer, value: unknown) {
  try {
    await settingsApi.set(row.key, value === undefined ? null : value);
    ElMessage.success(`已更新「${rowTitle(row)}」`);
    await uiStore.loadOptions();
    await load();
  } catch (error) {
    ElMessage.error(`更新失败：${errorText(error)}`);
    await load();
  }
}

async function onSelectChange(row: SettingRowWithLayer, value: string) {
  await write(row, value === "" ? null : value);
}

async function reset(row: SettingRowWithLayer) {
  await write(row, null);
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.section-actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.notice {
  margin-bottom: 12px;
}

.wide {
  width: 100%;
}

.row-control {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.row-desc {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
