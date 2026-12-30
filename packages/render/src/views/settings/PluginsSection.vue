<template>
  <div class="plugins-section">
    <div class="section-actions">
      <el-button size="small" @click="load">刷新</el-button>
      <el-button size="small" @click="reload">重新加载插件</el-button>
    </div>

    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主，插件列表读不到"
      :closable="false"
      show-icon
      class="notice"
    />
    <el-alert
      v-if="stateError"
      type="warning"
      :title="stateError"
      :closable="false"
      show-icon
      class="notice"
    />

    <div v-for="plugin in plugins" :key="plugin.id" class="card-row">
      <div class="row-main">
        <span class="mono">{{ plugin.id }}</span>
        <el-tag size="small" type="info">{{ plugin.origin }}</el-tag>
        <el-tag size="small" :type="stateType(plugin.state)">{{ plugin.state }}</el-tag>
        <span v-if="plugin.reason" class="muted">{{ plugin.reason }}</span>
      </div>
      <el-button
        v-if="plugin.origin === 'user'"
        size="small"
        :type="plugin.enabled ? 'warning' : 'primary'"
        @click="toggle(plugin)"
      >
        {{ plugin.enabled ? "停用" : "启用" }}
      </el-button>
      <span v-else class="muted">出厂预置</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";

import { errorText } from "../../apis/host.js";
import { pluginsApi, type PluginRow } from "../../apis/index.js";

const plugins = ref<PluginRow[]>([]);
const stateError = ref("");
const unavailable = ref(false);

function stateType(state: string): "success" | "warning" | "danger" | "info" {
  if (state === "installed") return "success";
  if (state === "failed") return "danger";
  return "info";
}

async function load() {
  try {
    const listing = await pluginsApi.list();
    plugins.value = listing.plugins;
    stateError.value = listing.stateError ?? "";
    unavailable.value = false;
  } catch {
    plugins.value = [];
    unavailable.value = true;
  }
}

async function reload() {
  try {
    const listing = await pluginsApi.reload();
    plugins.value = listing.plugins;
    stateError.value = listing.stateError ?? "";
    ElMessage.success("插件已重新加载");
  } catch (error) {
    ElMessage.error(`重新加载失败：${errorText(error)}`);
  }
}

async function toggle(plugin: PluginRow) {
  try {
    await pluginsApi.setEnabled(plugin.id, !plugin.enabled);
    ElMessage.success(`${plugin.id} 已${plugin.enabled ? "停用" : "启用"}`);
    await load();
  } catch (error) {
    ElMessage.error(`切换失败：${errorText(error)}`);
  }
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.section-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-bottom: 8px;
}

.notice {
  margin-bottom: 10px;
}

.card-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 8px;
}

.row-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.mono {
  font-family: monospace;
  font-size: 12px;
}

.muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
