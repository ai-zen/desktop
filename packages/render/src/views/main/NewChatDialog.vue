<template>
  <el-dialog
    :model-value="modelValue"
    title="新建对话"
    width="420px"
    :close-on-click-modal="false"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <el-form label-width="64px" @submit.prevent>
      <el-form-item label="助手">
        <el-select v-model="agentId" class="wide">
          <el-option v-for="agent in uiStore.agents" :key="agent.id" :label="agent.name" :value="agent.id">
            <div class="agent-option">
              <div class="agent-name">{{ agent.name }}</div>
              <div v-if="agent.description" class="agent-desc">{{ agent.description }}</div>
            </div>
          </el-option>
        </el-select>
      </el-form-item>
      <p class="hint">不选则使用设置项 default_agent 指向的助手定义。</p>
    </el-form>
    <template #footer>
      <el-button @click="cancel">取消</el-button>
      <el-button type="primary" :loading="creating" @click="confirm">创建</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { errorText } from "../../apis/host.js";
import { useUiStore } from "../../stores/ui.js";
import { useWorkspaceStore } from "../../stores/workspace.js";
import { useSessionsStore } from "../../stores/sessions.js";
import { useChatStore } from "../../stores/chat.js";

const props = defineProps<{ modelValue: boolean }>();
const emit = defineEmits<{
  "update:modelValue": [value: boolean];
}>();

const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const sessionsStore = useSessionsStore();
const chatStore = useChatStore();

const agentId = ref("");
const creating = ref(false);

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      agentId.value = uiStore.defaultAgent ?? uiStore.agents[0]?.id ?? "";
    }
  },
);

function cancel() {
  emit("update:modelValue", false);
}

async function confirm() {
  const workspaceId = workspaceStore.activeWorkspaceId;
  if (!workspaceId) {
    ElMessage.warning("请先选择一个工作空间");
    return;
  }
  creating.value = true;
  try {
    const session = await sessionsStore.create(workspaceId, agentId.value || undefined);
    emit("update:modelValue", false);
    try {
      await chatStore.openSession(session.id);
    } catch (error) {
      ElMessage.error(`对话已创建，但打开失败：${errorText(error)}`);
    }
  } catch (error) {
    ElMessage.error(`新建对话失败：${errorText(error)}`);
  } finally {
    creating.value = false;
  }
}
</script>

<style lang="scss" scoped>
.wide {
  width: 100%;
}

.agent-option {
  .agent-name {
    font-size: 14px;
  }

  .agent-desc {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}

.hint {
  margin: 0 0 0 64px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
