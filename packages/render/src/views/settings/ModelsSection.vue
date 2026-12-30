<template>
  <div class="models-section">
    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主，模型目录读不到"
      :closable="false"
      show-icon
      class="notice"
    />

    <template v-else>
      <div class="sub-head">
        <span>端点</span>
        <div class="sub-actions">
          <el-button size="small" @click="load">刷新</el-button>
          <el-button size="small" type="primary" @click="openEndpointCreate">新增端点</el-button>
        </div>
      </div>

      <div v-for="endpoint in endpoints" :key="endpoint.id" class="card-row">
        <div class="endpoint-row">
          <EndpointFields
            :model-value="endpointDraft[endpoint.id] ?? { name: '', base_url: '', api_key: '' }"
            @update:model-value="endpointDraft[endpoint.id] = $event"
          />
          <div class="row-actions">
            <el-button size="small" type="primary" @click="saveEndpoint(endpoint)">保存</el-button>
            <el-button size="small" type="danger" plain @click="deleteEndpoint(endpoint)">删除</el-button>
          </div>
        </div>
        <div class="row-note">
          id: {{ endpoint.id }}
          <el-tag
            v-if="(endpointDraft[endpoint.id]?.api_key ?? '').trim() !== ''"
            size="small"
            type="success"
            class="key-tag"
          >
            已配置 Key
          </el-tag>
          <el-tag v-else size="small" type="warning" class="key-tag">需要 Key</el-tag>
        </div>
      </div>

      <div class="sub-head">
        <span>文本模型</span>
        <el-button size="small" type="primary" @click="openModelCreate('text')">新增文本模型</el-button>
      </div>
      <div v-for="model in textModels" :key="model.id" class="card-row">
        <div class="row-grid model-grid">
          <span class="mono">{{ model.id }}</span>
          <span>{{ model.name || model.id }}</span>
          <span class="muted">端点 {{ model.endpoint_id }} · {{ model.model_name }}</span>
          <span class="muted">{{ model.family }}</span>
          <div class="row-actions">
            <el-button size="small" @click="openModelEdit('text', model as unknown as Record<string, unknown>)">
              编辑
            </el-button>
            <el-button size="small" @click="resetModel('text', model.id)">重置</el-button>
            <el-button size="small" type="danger" plain @click="deleteModel('text', model.id)">删除</el-button>
          </div>
        </div>
      </div>

      <div class="sub-head">
        <span>图片模型</span>
        <el-button size="small" type="primary" @click="openModelCreate('image')">新增图片模型</el-button>
      </div>
      <div v-for="model in imageModels" :key="model.id" class="card-row">
        <div class="row-grid model-grid">
          <span class="mono">{{ model.id }}</span>
          <span>{{ model.name || model.id }}</span>
          <span class="muted">端点 {{ model.endpoint_id }} · {{ model.model_name }}</span>
          <div class="row-actions">
            <el-button size="small" @click="openModelEdit('image', model as unknown as Record<string, unknown>)">
              编辑
            </el-button>
            <el-button size="small" @click="resetModel('image', model.id)">重置</el-button>
            <el-button size="small" type="danger" plain @click="deleteModel('image', model.id)">删除</el-button>
          </div>
        </div>
      </div>
    </template>

    <el-dialog v-model="endpointCreateOpen" title="新增端点" width="480px">
      <el-form label-width="90px">
        <el-form-item label="id"><el-input v-model="endpointCreate.id" /></el-form-item>
        <el-form-item label="端点">
          <EndpointFields v-model="endpointCreate" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="endpointCreateOpen = false">取消</el-button>
        <el-button type="primary" @click="createEndpoint">创建</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="jsonDialog.open" :title="jsonDialog.title" width="620px">
      <el-input v-model="jsonDialog.text" type="textarea" :rows="16" class="json-input" />
      <p v-if="jsonDialog.error" class="json-error">{{ jsonDialog.error }}</p>
      <template #footer>
        <el-button @click="jsonDialog.open = false">取消</el-button>
        <el-button type="primary" @click="submitJsonDialog">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { ImageModelRow, TextModelRow } from "@ai-zen/agents-sdk";

import EndpointFields from "../../components/EndpointFields.vue";
import { errorText } from "../../apis/host.js";
import { modelsApi } from "../../apis/index.js";
import { useUiStore } from "../../stores/ui.js";

type EndpointRow = Awaited<ReturnType<typeof modelsApi.endpoints.list>>["endpoints"][number];

const uiStore = useUiStore();
const unavailable = ref(false);

const endpoints = ref<EndpointRow[]>([]);
const textModels = ref<TextModelRow[]>([]);
const imageModels = ref<ImageModelRow[]>([]);
const endpointDraft = reactive<Record<string, { name: string; base_url: string; api_key: string }>>({});

const endpointCreateOpen = ref(false);
const endpointCreate = reactive({ id: "", name: "", base_url: "", api_key: "" });

type JsonTarget =
  | { kind: "create-text" }
  | { kind: "create-image" }
  | { kind: "edit-text"; id: string }
  | { kind: "edit-image"; id: string };

const jsonDialog = reactive({
  open: false,
  title: "",
  text: "",
  error: "",
  target: null as JsonTarget | null,
});

async function load() {
  try {
    const [endpointsResult, textResult, imageResult] = await Promise.all([
      modelsApi.endpoints.list(),
      modelsApi.textModels.list(),
      modelsApi.imageModels.list(),
    ]);
    endpoints.value = endpointsResult.endpoints;
    textModels.value = textResult.text_models;
    imageModels.value = imageResult.image_models;
    for (const key of Object.keys(endpointDraft)) delete endpointDraft[key];
    for (const endpoint of endpoints.value) {
      endpointDraft[endpoint.id] = {
        name: endpoint.name,
        base_url: endpoint.base_url,
        api_key: endpoint.api_key,
      };
    }
    unavailable.value = false;
  } catch {
    unavailable.value = true;
  }
}

function openEndpointCreate() {
  endpointCreate.id = "";
  endpointCreate.name = "";
  endpointCreate.base_url = "";
  endpointCreate.api_key = "";
  endpointCreateOpen.value = true;
}

async function createEndpoint() {
  try {
    await modelsApi.endpoints.create({
      id: endpointCreate.id,
      name: endpointCreate.name,
      base_url: endpointCreate.base_url,
      api_key: endpointCreate.api_key,
    });
    endpointCreateOpen.value = false;
    ElMessage.success("端点已创建");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`创建端点失败：${errorText(error)}`);
  }
}

async function saveEndpoint(endpoint: EndpointRow) {
  const draft = endpointDraft[endpoint.id];
  if (draft === undefined) return;
  try {
    await modelsApi.endpoints.update(endpoint.id, { ...draft });
    ElMessage.success("端点已保存");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`保存端点失败：${errorText(error)}`);
  }
}

async function deleteEndpoint(endpoint: EndpointRow) {
  try {
    await ElMessageBox.confirm(`确定删除端点「${endpoint.name || endpoint.id}」？`, "删除端点", {
      type: "warning",
    });
  } catch {
    return;
  }
  try {
    await modelsApi.endpoints.remove(endpoint.id);
    ElMessage.success("端点已删除");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`删除端点失败：${errorText(error)}`);
  }
}

function openModelCreate(kind: "text" | "image") {
  jsonDialog.target = kind === "text" ? { kind: "create-text" } : { kind: "create-image" };
  jsonDialog.title = kind === "text" ? "新增文本模型" : "新增图片模型";
  jsonDialog.text = JSON.stringify(
    kind === "text"
      ? {
          id: "my-model",
          name: "My Model",
          endpoint_id: "my-endpoint",
          model_name: "model-name",
          family: "chat-completions",
          vision: false,
          reasoning_levels: [],
        }
      : {
          id: "my-image-model",
          name: "My Image Model",
          endpoint_id: "my-endpoint",
          model_name: "image-model",
        },
    null,
    2,
  );
  jsonDialog.error = "";
  jsonDialog.open = true;
}

function openModelEdit(kind: "text" | "image", row: Record<string, unknown>) {
  jsonDialog.target =
    kind === "text"
      ? { kind: "edit-text", id: String(row["id"]) }
      : { kind: "edit-image", id: String(row["id"]) };
  jsonDialog.title = kind === "text" ? `编辑文本模型 ${String(row["id"])}` : `编辑图片模型 ${String(row["id"])}`;
  jsonDialog.text = JSON.stringify(row, null, 2);
  jsonDialog.error = "";
  jsonDialog.open = true;
}

async function submitJsonDialog() {
  const target = jsonDialog.target;
  if (target === null) return;
  let parsed: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(jsonDialog.text);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("必须是 JSON 对象");
    }
    parsed = value as Record<string, unknown>;
  } catch (error) {
    jsonDialog.error = `JSON 解析失败：${errorText(error)}`;
    return;
  }
  try {
    if (target.kind === "create-text") {
      await modelsApi.textModels.create(parsed);
    } else if (target.kind === "create-image") {
      await modelsApi.imageModels.create(parsed);
    } else if (target.kind === "edit-text") {
      const { id: _id, ...change } = parsed;
      await modelsApi.textModels.update(target.id, change);
    } else {
      const { id: _id, ...change } = parsed;
      await modelsApi.imageModels.update(target.id, change);
    }
    jsonDialog.open = false;
    ElMessage.success("模型已保存");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    jsonDialog.error = errorText(error);
  }
}

async function resetModel(kind: "text" | "image", id: string) {
  try {
    if (kind === "text") await modelsApi.textModels.reset(id);
    else await modelsApi.imageModels.reset(id);
    ElMessage.success("已恢复为出厂定义");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`重置失败：${errorText(error)}`);
  }
}

async function deleteModel(kind: "text" | "image", id: string) {
  try {
    await ElMessageBox.confirm(`确定删除模型「${id}」？`, "删除模型", { type: "warning" });
  } catch {
    return;
  }
  try {
    if (kind === "text") await modelsApi.textModels.remove(id);
    else await modelsApi.imageModels.remove(id);
    ElMessage.success("模型已删除");
    await load();
    await uiStore.loadOptions();
  } catch (error) {
    ElMessage.error(`删除模型失败：${errorText(error)}`);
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

.sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 14px 0 8px;
  font-size: 13px;
  font-weight: 600;
}

.sub-actions {
  display: flex;
  gap: 8px;
}

.card-row {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 8px;
}

.row-grid {
  display: grid;
  grid-template-columns: 1fr 1.4fr 1.4fr auto;
  gap: 8px;
  align-items: center;
}

.endpoint-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.key-tag {
  margin-left: 8px;
}

.model-grid {
  grid-template-columns: 1fr 1fr 1.4fr 0.8fr auto;
}

.row-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}

.row-note {
  margin-top: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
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
