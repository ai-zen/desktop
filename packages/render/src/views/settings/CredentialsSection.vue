<template>
  <div class="credentials-section">
    <div class="section-actions">
      <el-input v-model="note" size="small" placeholder="令牌备注（例如 laptop）" class="note-input" />
      <el-button size="small" type="primary" @click="create">创建令牌</el-button>
      <el-button size="small" @click="load">刷新</el-button>
    </div>

    <el-alert
      v-if="newToken !== ''"
      type="success"
      :closable="false"
      show-icon
      class="notice"
    >
      <template #title>新令牌（只显示这一次，请立即保存）</template>
      <div class="token-box">{{ newToken }}</div>
    </el-alert>

    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主，凭据列表读不到"
      :closable="false"
      show-icon
      class="notice"
    />

    <div class="sub-head">端点 API Key 状态</div>
    <div v-for="endpoint in uiStore.endpoints" :key="endpoint.id" class="card-row">
      <div class="row-main">
        <span class="mono">{{ endpoint.id }}</span>
        <span v-if="endpoint.name" class="muted">{{ endpoint.name }}</span>
        <el-tag size="small" :type="(endpoint.api_key ?? '').trim() !== '' ? 'success' : 'warning'">
          {{ (endpoint.api_key ?? '').trim() !== '' ? "已配置" : "需要 Key" }}
        </el-tag>
      </div>
    </div>

    <div class="sub-head">宿主访问令牌</div>
    <div v-for="credential in credentials" :key="credential.id" class="card-row">
      <div class="row-main">
        <span class="mono">{{ credential.id }}</span>
        <span v-if="credential.note" class="muted">{{ credential.note }}</span>
        <el-tag size="small" :type="credential.revoked_at !== null ? 'danger' : 'success'">
          {{ credential.revoked_at !== null ? "已撤销" : "有效" }}
        </el-tag>
      </div>
      <el-button
        v-if="credential.revoked_at === null"
        size="small"
        type="danger"
        plain
        @click="revoke(credential.id)"
      >
        撤销
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";

import { errorText } from "../../apis/host.js";
import { credentialsApi } from "../../apis/index.js";
import { useUiStore } from "../../stores/ui.js";
import type { CredentialRow } from "@ai-zen/agents-sdk";

const uiStore = useUiStore();

const credentials = ref<CredentialRow[]>([]);
const note = ref("");
const newToken = ref("");
const unavailable = ref(false);

async function load() {
  try {
    const result = await credentialsApi.list();
    credentials.value = result.credentials;
    unavailable.value = false;
  } catch {
    credentials.value = [];
    unavailable.value = true;
  }
}

async function create() {
  try {
    const result = await credentialsApi.create(note.value.trim());
    newToken.value = result.token;
    note.value = "";
    await load();
  } catch (error) {
    ElMessage.error(`创建令牌失败：${errorText(error)}`);
  }
}

async function revoke(id: string) {
  try {
    await credentialsApi.revoke(id);
    ElMessage.success("令牌已撤销");
    await load();
  } catch (error) {
    ElMessage.error(`撤销失败：${errorText(error)}`);
  }
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.sub-head {
  margin: 14px 0 8px;
  font-size: 13px;
  font-weight: 600;
}

.section-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}

.note-input {
  width: 240px;
}

.notice {
  margin-bottom: 12px;
}

.token-box {
  margin-top: 6px;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  user-select: all;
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
