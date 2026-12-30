<template>
  <teleport to="body">
    <div v-if="open" class="palette-overlay" @mousedown.self="close">
      <div class="palette">
        <input
          ref="inputRef"
          v-model="query"
          class="palette-input"
          placeholder="输入命令或搜索会话、模型…（↑↓ 选择，Enter 执行，Esc 关闭）"
          @keydown="onKeydown"
        />
        <div class="palette-list">
          <div
            v-for="(command, index) in filtered"
            :key="command.id"
            class="palette-item"
            :class="{ 'is-active': index === activeIndex }"
            @mousedown.prevent="runAt(index)"
            @mousemove="activeIndex = index"
          >
            <span class="group">{{ command.group }}</span>
            <span class="label">{{ command.label }}</span>
            <span v-if="command.hint" class="hint">{{ command.hint }}</span>
          </div>
          <div v-if="filtered.length === 0" class="palette-empty">没有匹配的命令</div>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { ElMessage } from "element-plus";

import { errorText } from "../../apis/host.js";
import { effortLabel, sessionLabel } from "../../lib/status.js";
import { useChatStore } from "../../stores/chat.js";
import { useSessionsStore } from "../../stores/sessions.js";
import { useUiStore } from "../../stores/ui.js";
import { useWorkspaceStore } from "../../stores/workspace.js";

interface PaletteCommand {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void | Promise<void>;
}

const uiStore = useUiStore();
const sessionsStore = useSessionsStore();
const workspaceStore = useWorkspaceStore();
const chatStore = useChatStore();

const open = ref(false);
const query = ref("");
const activeIndex = ref(0);
const inputRef = ref<HTMLInputElement | null>(null);

const effectiveModel = computed(() => {
  const view = chatStore.view;
  if (view === null) return undefined;
  const definition = uiStore.agentDocument(view.agent_id);
  const definitionModel =
    typeof definition?.["model_id"] === "string" ? definition["model_id"] : null;
  const modelId = view.model_id ?? definitionModel ?? uiStore.defaultModel;
  return uiStore.textModels.find((model) => model.id === modelId);
});

const commands = computed<PaletteCommand[]>(() => {
  const list: PaletteCommand[] = [];
  const hasSession = chatStore.view !== null;

  for (const session of sessionsStore.all) {
    list.push({
      id: `session:${session.id}`,
      group: "会话",
      label: sessionLabel(session),
      ...(session.alive && session.state !== "idle" ? { hint: "运行中" } : {}),
      run: async () => {
        workspaceStore.setActive(session.workspace_id);
        await chatStore.openSession(session.id);
      },
    });
  }

  if (hasSession) {
    for (const model of uiStore.textModels) {
      list.push({
        id: `model:${model.id}`,
        group: "模型",
        label: `切换模型：${model.name || model.id}`,
        ...(effectiveModel.value?.id === model.id ? { hint: "当前" } : {}),
        run: async () => {
          if (!chatStore.alive) {
            ElMessage.warning("会话未唤醒，无法切换模型");
            return;
          }
          await chatStore.setModel({ model_id: model.id });
          ElMessage.success(`已切换到 ${model.name || model.id}`);
        },
      });
    }
    const levels = effectiveModel.value?.reasoning_levels ?? [];
    list.push({
      id: "thinking:default",
      group: "思考档",
      label: "思考档：跟随默认",
      ...(chatStore.view?.reasoning_level === null ? { hint: "当前" } : {}),
      run: async () => {
        await chatStore.setModel({ reasoning_level: null });
        ElMessage.success("思考档已跟随默认");
      },
    });
    for (const level of levels) {
      list.push({
        id: `thinking:${level}`,
        group: "思考档",
        label: `思考档：${effortLabel(level)}`,
        ...(chatStore.view?.reasoning_level === level ? { hint: "当前" } : {}),
        run: async () => {
          await chatStore.setModel({ reasoning_level: level });
          ElMessage.success(`思考档已设为 ${effortLabel(level)}`);
        },
      });
    }
    list.push({
      id: "gate:input",
      group: "命令",
      label: `切换收信闸（当前${chatStore.inputPaused ? "关" : "开"}）`,
      run: async () => {
        await chatStore.gates({ input_paused: !chatStore.inputPaused });
      },
    });
    list.push({
      id: "gate:output",
      group: "命令",
      label: `切换受理闸（当前${chatStore.outputPaused ? "关" : "开"}）`,
      run: async () => {
        await chatStore.gates({ output_paused: !chatStore.outputPaused });
      },
    });
    list.push({
      id: "session:stop",
      group: "命令",
      label: "停止当前回答",
      run: async () => {
        if (!chatStore.working) {
          ElMessage.info("当前没有运行中的回答");
          return;
        }
        await chatStore.cancel();
      },
    });
    list.push({
      id: "session:continue",
      group: "命令",
      label: "继续执行",
      run: async () => {
        await chatStore.continueRun();
      },
    });
    list.push({
      id: "session:refresh",
      group: "命令",
      label: "重新加载当前会话",
      run: async () => {
        await chatStore.refreshActive();
      },
    });
  }

  list.push({
    id: "command:new-chat",
    group: "命令",
    label: "新建对话（默认助手）",
    run: async () => {
      const workspaceId = workspaceStore.activeWorkspaceId;
      if (workspaceId === "") {
        ElMessage.warning("请先选择一个工作空间");
        return;
      }
      const session = await sessionsStore.create(workspaceId, uiStore.defaultAgent ?? undefined);
      await chatStore.openSession(session.id);
    },
  });
  list.push({
    id: "command:settings",
    group: "命令",
    label: "打开设置",
    run: () => uiStore.setView("settings"),
  });

  return list;
});

const filtered = computed(() => {
  const keyword = query.value.trim().toLowerCase();
  if (keyword === "") return commands.value;
  return commands.value.filter((command) =>
    `${command.group} ${command.label} ${command.hint ?? ""}`.toLowerCase().includes(keyword),
  );
});

watch(filtered, () => {
  activeIndex.value = 0;
});

function show() {
  if (uiStore.currentView !== "main") return;
  open.value = true;
  query.value = "";
  activeIndex.value = 0;
  void nextTick(() => inputRef.value?.focus());
}

function close() {
  open.value = false;
}

function move(step: number) {
  const count = filtered.value.length;
  if (count === 0) return;
  activeIndex.value = (activeIndex.value + step + count) % count;
}

async function runAt(index: number) {
  const command = filtered.value[index];
  if (command === undefined) return;
  close();
  try {
    await command.run();
  } catch (error) {
    ElMessage.error(`执行失败：${errorText(error)}`);
  }
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    close();
    return;
  }
  if (event.key === "ArrowDown") {
    event.preventDefault();
    move(1);
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    move(-1);
    return;
  }
  if (event.key === "Enter") {
    event.preventDefault();
    void runAt(activeIndex.value);
  }
}

function onWindowKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && (event.key === "k" || event.key === "K")) {
    event.preventDefault();
    if (open.value) close();
    else show();
  }
}

onMounted(() => {
  window.addEventListener("keydown", onWindowKeydown);
});

onUnmounted(() => {
  window.removeEventListener("keydown", onWindowKeydown);
});
</script>

<style lang="scss" scoped>
.palette-overlay {
  position: fixed;
  inset: 0;
  z-index: 4000;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 12vh;
  background: rgba(0, 0, 0, 0.35);
}

.palette {
  width: min(620px, 90vw);
  max-height: 60vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  box-shadow: var(--el-box-shadow-light);
}

.palette-input {
  width: 100%;
  padding: 12px 14px;
  border: none;
  border-bottom: 1px solid var(--el-border-color-lighter);
  outline: none;
  font-size: 14px;
  background: transparent;
  color: var(--el-text-color-primary);
  box-sizing: border-box;
}

.palette-list {
  overflow-y: auto;
  padding: 4px;
}

.palette-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;

  &.is-active {
    background: rgba(var(--el-color-primary-rgb), 0.12);
    color: var(--el-color-primary);
  }

  .group {
    flex-shrink: 0;
    padding: 0 6px;
    border-radius: 4px;
    font-size: 11px;
    background: var(--el-fill-color-light);
    color: var(--el-text-color-secondary);
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .hint {
    flex-shrink: 0;
    font-size: 11px;
    color: var(--el-text-color-secondary);
  }
}

.palette-empty {
  padding: 18px 10px;
  text-align: center;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
