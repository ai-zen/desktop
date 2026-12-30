<template>
  <div class="mini-ask">
    <div class="mini-header">
      <span class="mini-title">快速提问</span>
      <span class="mini-context">{{ contextText }}</span>
      <button class="mini-close" title="关闭" @click="hide">×</button>
    </div>
    <textarea
      ref="inputRef"
      v-model="text"
      class="mini-input"
      rows="2"
      placeholder="直接给当前会话发消息（Enter 发送，Shift+Enter 换行，Esc 关闭）"
      @keydown="onKeydown"
    />
    <div class="mini-footer">
      <span v-if="error" class="mini-error">{{ error }}</span>
      <span v-else class="mini-hint">发送到主窗口当前激活的会话</span>
      <button class="mini-send" :disabled="sending || text.trim() === ''" @click="send">
        {{ sending ? "发送中…" : "发送" }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { MINI_FOCUS_CHANNEL } from "@ai-zen/desktop-shared";

import { errorText } from "../../apis/host.js";
import { sessionApi } from "../../apis/index.js";

interface MiniContext {
  session_id: string;
  name: string;
}

const inputRef = ref<HTMLTextAreaElement | null>(null);
const context = ref<MiniContext | null>(null);
const text = ref("");
const sending = ref(false);
const error = ref("");

const contextText = computed(() =>
  context.value === null ? "当前没有打开的会话" : context.value.name || context.value.session_id,
);

async function refreshContext(): Promise<void> {
  try {
    context.value = await window.electronAPI.app.mini.getContext();
  } catch {
    context.value = null;
  }
}

function focusInput(): void {
  void refreshContext();
  requestAnimationFrame(() => inputRef.value?.focus());
}

function hide(): void {
  window.electronAPI.app.mini.hide();
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    hide();
    return;
  }
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    void send();
  }
}

async function send(): Promise<void> {
  const content = text.value.trim();
  if (content === "" || sending.value) return;
  await refreshContext();
  const current = context.value;
  if (current === null) {
    error.value = "主窗口当前没有打开的会话";
    return;
  }
  sending.value = true;
  error.value = "";
  try {
    await sessionApi.push(current.session_id, content, {});
    text.value = "";
    hide();
  } catch (cause) {
    error.value = `发送失败：${errorText(cause)}`;
  } finally {
    sending.value = false;
  }
}

let stopFocus: (() => void) | null = null;

onMounted(() => {
  const onFocus = (): void => focusInput();
  window.electronAPI.on(MINI_FOCUS_CHANNEL, onFocus);
  stopFocus = () => window.electronAPI.off(MINI_FOCUS_CHANNEL, onFocus);
  focusInput();
});

onUnmounted(() => {
  stopFocus?.();
});
</script>

<style lang="scss" scoped>
.mini-ask {
  height: 100vh;
  display: flex;
  flex-direction: column;
  padding: 8px 10px 10px;
  gap: 6px;
  background: var(--el-bg-color, #ffffff);
  color: var(--el-text-color-primary, #1f2329);
  box-sizing: border-box;
  border: 1px solid var(--el-border-color, #dcdfe6);
}

.mini-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  -webkit-app-region: drag;
  user-select: none;
}

.mini-title {
  font-weight: 600;
}

.mini-context {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-secondary, #909399);
}

.mini-close {
  -webkit-app-region: no-drag;
  border: none;
  background: transparent;
  color: var(--el-text-color-secondary, #909399);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.mini-input {
  flex: 1;
  width: 100%;
  resize: none;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 13px;
  line-height: 1.5;
  outline: none;
  background: var(--el-fill-color-light, #f5f7fa);
  color: inherit;
  box-sizing: border-box;
  -webkit-app-region: no-drag;

  &:focus {
    border-color: var(--el-color-primary, #409eff);
  }
}

.mini-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  -webkit-app-region: no-drag;
}

.mini-hint {
  color: var(--el-text-color-secondary, #909399);
}

.mini-error {
  color: var(--el-color-danger, #f56c6c);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mini-send {
  border: none;
  border-radius: 4px;
  padding: 4px 12px;
  background: var(--el-color-primary, #409eff);
  color: #fff;
  font-size: 12px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
}
</style>
