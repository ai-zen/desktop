<template>
  <div class="agents-section">
    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主，助手定义读不到"
      :closable="false"
      show-icon
      class="notice"
    />

    <template v-else>
      <div class="section-actions">
        <el-button size="small" @click="load">刷新</el-button>
        <el-button size="small" type="primary" @click="openCreate">新增助手</el-button>
      </div>

      <div v-for="agent in agents" :key="agent.id" class="card-row">
        <div class="row-main">
          <span class="mono">{{ agent.id }}</span>
          <span>{{ agent.name || agent.id }}</span>
          <span v-if="agent.description" class="muted">{{ agent.description }}</span>
        </div>
        <div class="row-actions">
          <el-button size="small" @click="openEdit(agent)">编辑</el-button>
          <el-button size="small" @click="resetAgent(agent.id)">重置</el-button>
          <el-button size="small" type="danger" plain @click="deleteAgent(agent.id)">删除</el-button>
        </div>
      </div>
    </template>

    <el-dialog v-model="dialog.open" :title="dialog.title" width="680px">
      <el-input v-model="dialog.text" type="textarea" :rows="20" class="json-input" />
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

import { errorText } from "../../apis/host.js";
import { agentsApi } from "../../apis/index.js";
import { useUiStore } from "../../stores/ui.js";

const uiStore = useUiStore();
interface AgentRow {
  id: string;
  name: string;
  description: string;
  document: Record<string, unknown>;
}

function rowOf(document: Record<string, unknown>): AgentRow {
  const id = typeof document["id"] === "string" ? document["id"] : "";
  return {
    id,
    name: typeof document["name"] === "string" && document["name"] !== "" ? document["name"] : id,
    description: typeof document["description"] === "string" ? document["description"] : "",
    document,
  };
}

const agents = ref<AgentRow[]>([]);
const unavailable = ref(false);

const dialog = reactive({
  open: false,
  title: "",
  text: "",
  error: "",
  editingId: null as string | null,
});

async function load() {
  try {
    const result = await agentsApi.list();
    agents.value = result.agents.map(rowOf);
    unavailable.value = false;
  } catch {
    agents.value = [];
    unavailable.value = true;
  }
}

function openCreate() {
  dialog.editingId = null;
  dialog.title = "新增助手定义";
  dialog.text = JSON.stringify(
    {
      version: 2,
      id: "my-agent",
      name: "My Agent",
      description: "",
      messages: [{ role: "system", content: "你是一个有用的助手。" }],
      model_id: null,
      permissions: {},
    },
    null,
    2,
  );
  dialog.error = "";
  dialog.open = true;
}

function openEdit(agent: AgentRow) {
  dialog.editingId = agent.id;
  dialog.title = `编辑助手 ${dialog.editingId}`;
  dialog.text = JSON.stringify(agent.document, null, 2);
  dialog.error = "";
  dialog.open = true;
}

async function submit() {
  let parsed: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(dialog.text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("必须是 JSON 对象");
    }
    parsed = value as Record<string, unknown>;
  } catch (error) {
    dialog.error = `JSON 解析失败：${errorText(error)}`;
    return;
  }
  try {
    if (dialog.editingId === null) {
      await agentsApi.create(parsed);
    } else {
      await agentsApi.update(dialog.editingId, parsed);
    }
    dialog.open = false;
    ElMessage.success("助手定义已保存");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    dialog.error = errorText(error);
  }
}

async function resetAgent(id: string) {
  try {
    await agentsApi.reset(id);
    ElMessage.success("已恢复为出厂定义");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`重置失败：${errorText(error)}`);
  }
}

async function deleteAgent(id: string) {
  try {
    await ElMessageBox.confirm(`确定删除助手定义「${id}」？`, "删除助手", { type: "warning" });
  } catch {
    return;
  }
  try {
    await agentsApi.remove(id);
    ElMessage.success("助手定义已删除");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`删除失败：${errorText(error)}`);
  }
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.notice {
  margin-bottom: 12px;
}

.section-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-bottom: 8px;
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
  gap: 10px;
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
