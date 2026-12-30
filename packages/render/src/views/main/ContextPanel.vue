<template>
  <div class="context-panel">
    <div class="section-actions">
      <el-button size="small" :loading="loading" @click="load">刷新</el-button>
    </div>

    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon class="notice" />

    <div class="kv">
      <span class="k">会话 ID</span>
      <span class="v mono">{{ sessionId || "-" }}</span>
      <span class="k">工作区路径</span>
      <span class="v mono">{{ workspacePath || "-" }}</span>
      <span class="k">模型</span>
      <span class="v">{{ modelText }}</span>
      <span class="k">思考档</span>
      <span class="v">{{ thinkingText }}</span>
      <span class="k">记忆文件</span>
      <span class="v mono">{{ memoryFile || "-" }}</span>
      <span class="k">数据根</span>
      <span class="v mono">{{ appInfo?.data_root ?? "-" }}</span>
      <span class="k">宿主日志</span>
      <span class="v mono">{{ appInfo?.host_log ?? "-" }}</span>
    </div>

    <div class="section-title">可见工具（{{ context?.tools.length ?? 0 }}）</div>
    <div class="tags">
      <el-tag v-for="name in context?.tools ?? []" :key="name" size="small" type="info">{{ name }}</el-tag>
      <span v-if="(context?.tools.length ?? 0) === 0" class="empty">无</span>
    </div>

    <div class="section-title">可见技能（{{ context?.skills.length ?? 0 }}）</div>
    <div class="tags">
      <el-tag v-for="name in context?.skills ?? []" :key="name" size="small" type="success">{{ name }}</el-tag>
      <span v-if="(context?.skills.length ?? 0) === 0" class="empty">无</span>
    </div>

    <div class="section-title">可见 MCP（{{ context?.mcps.length ?? 0 }}）</div>
    <div class="tags">
      <el-tag v-for="name in context?.mcps ?? []" :key="name" size="small" type="warning">{{ name }}</el-tag>
      <span v-if="(context?.mcps.length ?? 0) === 0" class="empty">无</span>
    </div>

    <div class="section-title">插件（{{ plugins.length }}）</div>
    <div class="tags">
      <el-tag
        v-for="plugin in plugins"
        :key="plugin.id"
        size="small"
        :type="plugin.state === 'failed' ? 'danger' : plugin.enabled ? 'success' : 'info'"
      >
        {{ plugin.id }} · {{ plugin.state }}
      </el-tag>
      <span v-if="plugins.length === 0" class="empty">无</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import type { AppInfo } from "@ai-zen/desktop-shared";

import { errorText } from "../../apis/host.js";
import { pluginsApi, sessionApi, type PluginRow, type SessionContextView } from "../../apis/index.js";
import { effortLabel, sessionStatusOf } from "../../lib/status.js";
import { useChatStore } from "../../stores/chat.js";
import { useUiStore } from "../../stores/ui.js";
import { useWorkspaceStore } from "../../stores/workspace.js";

const chatStore = useChatStore();
const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();

const context = ref<SessionContextView | null>(null);
const plugins = ref<PluginRow[]>([]);
const appInfo = ref<AppInfo | null>(null);
const error = ref("");
const loading = ref(false);

const sessionId = computed(() => chatStore.activeSessionId);
const workspacePath = computed(() => {
  const session = chatStore.view;
  if (session === null) return "";
  const workspace = workspaceStore.workspaces.find((row) => row.id === session.workspace_id);
  return workspace?.cwd ?? "";
});
const definition = computed(() => uiStore.agentDocument(chatStore.view?.agent_id));
const status = computed(() => {
  if (chatStore.snapshot === null) return null;
  return sessionStatusOf({
    snapshot: chatStore.snapshot,
    streamOf: (id) => chatStore.streamOf(id),
    models: uiStore.textModels,
    agentDocument: definition.value,
    defaultModel: uiStore.defaultModel,
    rate: chatStore.rate,
  });
});
const modelText = computed(() => {
  const view = status.value;
  if (view === null) return "-";
  return `${view.model.name}（${view.model.source}）`;
});
const thinkingText = computed(() => {
  const thinking = status.value?.thinking;
  if (thinking === undefined) return "-";
  if (thinking.selected === null) return "跟随默认";
  return effortLabel(thinking.selected);
});
const memoryFile = computed(() => context.value?.memory_file ?? appInfo.value?.memory_file ?? "");

async function load() {
  const id = sessionId.value;
  loading.value = true;
  error.value = "";
  try {
    const [app, listing] = await Promise.all([
      window.electronAPI.app.info(),
      pluginsApi.list().catch(() => ({ plugins: [] as PluginRow[] })),
    ]);
    appInfo.value = app;
    plugins.value = listing.plugins;
    if (id === "") {
      context.value = null;
      return;
    }
    const result = await sessionApi.context(id);
    if (id !== sessionId.value) return;
    context.value = result.context;
  } catch (cause) {
    error.value = `读取上下文失败：${errorText(cause)}`;
  } finally {
    loading.value = false;
  }
}

watch(sessionId, () => {
  void load();
});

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
  margin-bottom: 10px;
}

.kv {
  display: grid;
  grid-template-columns: 72px 1fr;
  gap: 6px 8px;
  font-size: 12px;
  line-height: 1.5;

  .k {
    color: var(--el-text-color-secondary);
  }

  .v {
    min-width: 0;
    word-break: break-all;
  }

  .mono {
    font-family: monospace;
    font-size: 11px;
  }
}

.section-title {
  margin: 14px 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.empty {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
