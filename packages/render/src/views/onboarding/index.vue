<template>
  <div class="onboarding-view">
    <div class="onboarding-card">
      <div class="logo">
        <el-icon :size="52" color="var(--el-color-primary)"><Key /></el-icon>
      </div>

      <h1 class="title">填写 API Key</h1>
      <p class="desc">
        连接已建立。为要使用的端点填入 API Key，保存后即可开始对话；也可以稍后在设置页的「模型」里修改。
      </p>

      <el-alert
        v-if="unavailable"
        type="info"
        title="端点列表读不到，请稍后重试或去设置页检查连接"
        :closable="false"
        show-icon
        class="notice"
      />

      <template v-else>
        <p v-if="uiStore.endpoints.length === 0" class="empty">
          宿主里还没有端点，请到设置页的「模型」里新增。
        </p>

        <div v-for="endpoint in uiStore.endpoints" :key="endpoint.id" class="endpoint-card">
          <div class="endpoint-head">
            <span class="endpoint-name">{{ endpoint.name || endpoint.id }}</span>
            <span class="endpoint-id">{{ endpoint.id }}</span>
            <el-tag v-if="hasKey(endpoint.id)" size="small" type="success">已配置</el-tag>
          </div>
          <EndpointFields :model-value="draftOf(endpoint)" @update:model-value="setDraft(endpoint.id, $event)" />
          <div class="endpoint-actions">
            <el-button
              size="small"
              type="primary"
              :loading="savingId === endpoint.id"
              @click="save(endpoint.id)"
            >
              保存并进入
            </el-button>
          </div>
        </div>
      </template>

      <div class="actions">
        <el-button text @click="goSettings">去设置</el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { Key } from "@element-plus/icons-vue";

import EndpointFields from "../../components/EndpointFields.vue";
import { errorText } from "../../apis/host.js";
import { modelsApi } from "../../apis/index.js";
import { useUiStore } from "../../stores/ui.js";

interface EndpointDraft {
  name: string;
  base_url: string;
  api_key: string;
}

interface EndpointRow {
  id: string;
  name: string;
  base_url: string;
  api_key: string;
}

const uiStore = useUiStore();
const drafts = reactive<Record<string, EndpointDraft>>({});
const savingId = ref("");
const unavailable = ref(false);

function draftOf(endpoint: EndpointRow): EndpointDraft {
  return drafts[endpoint.id] ?? { name: endpoint.name, base_url: endpoint.base_url, api_key: endpoint.api_key };
}

function setDraft(id: string, value: EndpointDraft) {
  drafts[id] = value;
}

function hasKey(id: string | undefined): boolean {
  if (id === undefined) return false;
  return (drafts[id]?.api_key ?? "").trim() !== "";
}

function syncDrafts() {
  for (const endpoint of uiStore.endpoints) {
    if (drafts[endpoint.id] === undefined) {
      drafts[endpoint.id] = {
        name: endpoint.name,
        base_url: endpoint.base_url,
        api_key: endpoint.api_key,
      };
    }
  }
}

async function load() {
  try {
    await uiStore.loadOptions();
    syncDrafts();
    unavailable.value = false;
  } catch {
    unavailable.value = true;
  }
}

async function save(id: string) {
  const draft = drafts[id];
  if (draft === undefined) return;
  const apiKey = draft.api_key.trim();
  if (apiKey === "") {
    ElMessage.warning("请先填写 API Key");
    return;
  }
  savingId.value = id;
  try {
    const change = { name: draft.name, base_url: draft.base_url, api_key: apiKey };
    await modelsApi.endpoints.update(id, change);
    drafts[id] = { ...draft, api_key: apiKey };
    await uiStore.loadOptions();
    ElMessage.success("API Key 已保存");
  } catch (error) {
    ElMessage.error(`保存 API Key 失败：${errorText(error)}`);
  } finally {
    savingId.value = "";
  }
}

function goSettings() {
  uiStore.setView("settings");
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.onboarding-view {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px 8px;
  overflow-y: auto;
}

.onboarding-card {
  width: 100%;
  max-width: 680px;
  padding: 36px 40px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.06);
}

.logo {
  display: flex;
  justify-content: center;
  margin-bottom: 12px;
}

.title {
  font-size: 24px;
  font-weight: 700;
  margin: 0 0 10px 0;
  text-align: center;
}

.desc {
  font-size: 14px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
  margin: 0 0 20px 0;
  text-align: center;
}

.notice {
  margin-bottom: 12px;
}

.empty {
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  padding: 16px 0;
}

.endpoint-card {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 10px 12px;
  margin-bottom: 10px;
}

.endpoint-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.endpoint-name {
  font-size: 14px;
  font-weight: 600;
}

.endpoint-id {
  font-family: monospace;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.endpoint-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}

.actions {
  display: flex;
  justify-content: center;
  margin-top: 12px;
}
</style>
