<template>
  <div class="settings-view">
    <div class="settings-card">
      <div class="settings-header">
        <h2 class="title">设置</h2>
        <el-button text :icon="Back" @click="goBack">返回</el-button>
      </div>

      <el-tabs v-model="activeTab">
        <el-tab-pane label="连接" name="connection">
          <ConnectionSection />
        </el-tab-pane>
        <el-tab-pane label="宿主" name="host">
          <HostSection />
        </el-tab-pane>
        <el-tab-pane label="通用" name="general">
          <GeneralSection />
        </el-tab-pane>
        <el-tab-pane label="模型" name="models">
          <ModelsSection />
        </el-tab-pane>
        <el-tab-pane label="助手" name="agents">
          <AgentsSection />
        </el-tab-pane>
        <el-tab-pane label="MCP" name="mcp">
          <McpSection />
        </el-tab-pane>
        <el-tab-pane label="插件" name="plugins">
          <PluginsSection />
        </el-tab-pane>
        <el-tab-pane label="凭据" name="credentials">
          <CredentialsSection />
        </el-tab-pane>
        <el-tab-pane label="定时" name="schedules">
          <SchedulesSection />
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { Back } from "@element-plus/icons-vue";

import ConnectionSection from "./ConnectionSection.vue";
import GeneralSection from "./GeneralSection.vue";
import ModelsSection from "./ModelsSection.vue";
import AgentsSection from "./AgentsSection.vue";
import McpSection from "./McpSection.vue";
import PluginsSection from "./PluginsSection.vue";
import CredentialsSection from "./CredentialsSection.vue";
import SchedulesSection from "./SchedulesSection.vue";
import { useUiStore } from "../../stores/ui.js";
import { useWorkspaceStore } from "../../stores/workspace.js";

const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const activeTab = ref("connection");

function goBack() {
  uiStore.setView(workspaceStore.workspaces.length === 0 ? "guide" : "main");
}
</script>

<style lang="scss" scoped>
.settings-view {
  flex: 1;
  display: flex;
  justify-content: center;
  padding: 24px 16px;
  overflow-y: auto;
}

.settings-card {
  width: 100%;
  max-width: 860px;
  padding: 28px 32px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.06);
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;

  .title {
    font-size: 20px;
    font-weight: 700;
    margin: 0;
  }
}
</style>
