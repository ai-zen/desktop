<template>
  <div class="mcp-section">
    <el-form inline>
      <el-form-item label="工作空间">
        <el-select v-model="workspaceId" class="ws-select" @change="load">
          <el-option
            v-for="workspace in workspaceStore.workspaces"
            :key="workspace.id"
            :label="workspace.name"
            :value="workspace.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="可写层级">
        <el-select v-model="scope">
          <el-option label="用户级" value="user" />
          <el-option label="项目 .ai-zen" value="workspaceAiZen" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button @click="load">刷新</el-button>
        <el-button type="primary" @click="openCreate">新增 MCP</el-button>
      </el-form-item>
    </el-form>

    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主或未选择工作空间，MCP 配置读不到"
      :closable="false"
      show-icon
      class="notice"
    />

    <div v-for="row in servers" :key="`${row.scope}:${row.server.id}`" class="card-row">
      <div class="row-main">
        <el-tag size="small" type="info">{{ row.scope }}</el-tag>
        <span class="mono">{{ row.server.id }}</span>
        <el-tag size="small" :type="stateTagType(row.state)">
          {{ stateLabel(row.state) }}
        </el-tag>
        <el-tag v-if="needsKey(row.server)" size="small" type="warning">需要 Key</el-tag>
        <span class="muted">{{ describe(row.server) }}</span>
      </div>
      <div class="row-actions">
        <el-button
          size="small"
          :loading="testingId === `${row.scope}:${row.server.id}`"
          :disabled="row.server.disabled === true"
          @click="testServer(row)"
        >
          测试连接
        </el-button>
        <el-button size="small" :disabled="!writable(row.scope)" @click="openEdit(row)">编辑</el-button>
        <el-button
          size="small"
          type="danger"
          plain
          :disabled="!writable(row.scope)"
          @click="removeServer(row)"
        >
          删除
        </el-button>
      </div>
    </div>

    <el-dialog v-model="dialog.open" :title="dialog.title" width="620px">
      <el-input v-model="dialog.text" type="textarea" :rows="16" class="json-input" />
      <p v-if="dialog.error" class="json-error">{{ dialog.error }}</p>
      <template #footer>
        <el-button @click="dialog.open = false">取消</el-button>
        <el-button type="primary" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { McpLayer, McpServer } from "@ai-zen/agents-sdk";

import { errorText } from "../../apis/host.js";
import { mcpApi, type McpConnectionState } from "../../apis/index.js";
import { useWorkspaceStore } from "../../stores/workspace.js";

interface ServerRow {
  scope: McpLayer;
  server: McpServer;
  state: McpConnectionState;
}

const workspaceStore = useWorkspaceStore();
const workspaceId = ref(workspaceStore.activeWorkspaceId);
const scope = ref<McpLayer>("user");
const servers = ref<ServerRow[]>([]);
const unavailable = ref(false);
const testingId = ref("");

const dialog = reactive({
  open: false,
  title: "",
  text: "",
  error: "",
});

function writable(layer: McpLayer): boolean {
  return layer === "user" || layer === "workspaceAiZen";
}

function describe(server: McpServer): string {
  if (server.disabled === true) return "已停用";
  if (server.transport === "stdio" || server.command !== undefined) {
    return `${server.command ?? ""} ${(server.args ?? []).join(" ")}`.trim();
  }
  return server.url ?? "";
}

function stateLabel(state: McpConnectionState): string {
  if (state === "connected") return "已连接";
  if (state === "connecting") return "连接中";
  if (state === "error") return "错误";
  return "未连接";
}

function stateTagType(state: McpConnectionState): "success" | "warning" | "danger" | "info" {
  if (state === "connected") return "success";
  if (state === "connecting") return "warning";
  if (state === "error") return "danger";
  return "info";
}

function needsKey(server: McpServer): boolean {
  const entries = [
    ...Object.entries(server.env ?? {}),
    ...Object.entries(server.headers ?? {}),
  ];
  return entries.some(([key, value]) => /(API_KEY|TOKEN|SECRET|PASSWORD)/i.test(key) && value.trim() === "");
}

async function testServer(row: ServerRow) {
  if (workspaceId.value === "") return;
  const id = `${row.scope}:${row.server.id}`;
  testingId.value = id;
  try {
    const result = await mcpApi.test(workspaceId.value, row.server.id);
    ElMessage.success(
      `已连接 ${result.server_id}：工具 ${result.tools} · 资源 ${result.resources} · 技能 ${result.skills}`,
    );
    await load();
  } catch (error) {
    ElMessage.error(`测试连接失败：${errorText(error)}`);
    await load();
  } finally {
    testingId.value = "";
  }
}

async function load() {
  if (workspaceId.value === "") {
    servers.value = [];
    return;
  }
  try {
    const result = await mcpApi.status(workspaceId.value);
    servers.value = result.servers;
    unavailable.value = false;
  } catch {
    servers.value = [];
    unavailable.value = true;
  }
}

function openCreate() {
  dialog.title = `新增 MCP（${scope.value}）`;
  dialog.text = JSON.stringify(
    {
      id: "my-mcp",
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-example"],
    },
    null,
    2,
  );
  dialog.error = "";
  dialog.open = true;
}

function openEdit(row: ServerRow) {
  scope.value = row.scope;
  dialog.title = `编辑 MCP ${row.server.id}`;
  dialog.text = JSON.stringify(row.server, null, 2);
  dialog.error = "";
  dialog.open = true;
}

async function submit() {
  if (workspaceId.value === "") {
    dialog.error = "请先选择工作空间";
    return;
  }
  let parsed: McpServer;
  try {
    const value: unknown = JSON.parse(dialog.text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("必须是 JSON 对象");
    }
    parsed = value as McpServer;
  } catch (error) {
    dialog.error = `JSON 解析失败：${errorText(error)}`;
    return;
  }
  try {
    await mcpApi.save(workspaceId.value, scope.value, parsed);
    dialog.open = false;
    ElMessage.success("MCP 配置已保存");
    await load();
  } catch (error) {
    dialog.error = errorText(error);
  }
}

async function removeServer(row: ServerRow) {
  if (workspaceId.value === "") return;
  try {
    await ElMessageBox.confirm(`确定删除 MCP「${row.server.id}」？`, "删除 MCP", {
      type: "warning",
    });
  } catch {
    return;
  }
  try {
    await mcpApi.remove(workspaceId.value, row.scope, row.server.id);
    ElMessage.success("MCP 配置已删除");
    await load();
  } catch (error) {
    ElMessage.error(`删除失败：${errorText(error)}`);
  }
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.ws-select {
  width: 220px;
}

.notice {
  margin-bottom: 12px;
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

.row-actions {
  display: flex;
  gap: 6px;
  flex-shrink: 0;
}

.mono {
  font-family: monospace;
  font-size: 12px;
}

.muted {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.json-input :deep(.el-textarea__inner) {
  font-family: monospace;
  font-size: 12px;
}

.json-error {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--el-color-danger);
}
</style>
