<template>
  <div class="child-card">
    <div class="child-head">
      <span class="child-name">{{ sessionLabel(session) }}</span>
      <el-tag v-if="alive" size="small" type="success">运行中</el-tag>
      <el-tag v-else size="small" type="info">未唤醒</el-tag>
      <el-tag v-if="stateText" size="small" type="warning">{{ stateText }}</el-tag>
      <el-button size="small" text type="primary" @click="$emit('open', session.id)">打开</el-button>
    </div>
    <div class="child-id">{{ session.id }}</div>
    <div v-if="error" class="child-error">{{ error }}</div>
    <div v-else-if="preview.length === 0" class="child-empty">暂无消息</div>
    <div v-for="message in preview" :key="message.id" class="child-message" :class="`is-${message.role}`">
      <span class="role">{{ message.role === "assistant" ? "答复" : message.role === "user" ? "输入" : message.role }}</span>
      <span class="text">{{ message.text }}</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import type { SessionView } from "@ai-zen/agents-sdk";

import { errorText } from "../../apis/host.js";
import { sessionApi } from "../../apis/index.js";
import { SessionMirror, type SessionMirrorSnapshot } from "../../lib/sessionMirror.js";
import { displayContent, sessionLabel } from "../../lib/status.js";

const props = defineProps<{ session: SessionView }>();
defineEmits<{ open: [sessionId: string] }>();

interface PreviewMessage {
  id: string;
  role: string;
  text: string;
}

const snapshot = ref<SessionMirrorSnapshot | null>(null);
const preview = ref<PreviewMessage[]>([]);
const error = ref("");
let mirror: SessionMirror | null = null;
let stopStream: (() => void) | null = null;
let disposed = false;

const alive = computed(() => snapshot.value?.alive ?? props.session.alive);
const stateText = computed(() => {
  const state = snapshot.value?.status?.state;
  if (state === "working") return "思考中";
  if (state === "pending") return "排队中";
  return "";
});

function refresh(mirrorInstance: SessionMirror): void {
  const snap = mirrorInstance.snapshot();
  snapshot.value = snap;
  preview.value = snap.messages
    .filter((message) => message.hidden !== true)
    .slice(-3)
    .map((message) => ({
      id: message.id,
      role: message.role,
      text: collapse(displayContent(message, mirrorInstance.streamOf(message.id))).slice(0, 260),
    }));
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

async function start(): Promise<void> {
  stopStream?.();
  stopStream = null;
  error.value = "";
  mirror = new SessionMirror(props.session.id);
  try {
    const opened = await sessionApi.open(props.session.id);
    if (disposed) return;
    mirror.applyOpen(opened);
    refresh(mirror);
  } catch (cause) {
    if (disposed) return;
    error.value = `无法读取消息：${errorText(cause)}`;
    return;
  }
  try {
    const stop = await sessionApi.update(props.session.id, {
      onData: (frame) => {
        if (disposed || mirror === null) return;
        mirror.apply(frame);
        refresh(mirror);
      },
      onError: () => undefined,
    });
    if (disposed) {
      stop();
      return;
    }
    stopStream = stop;
  } catch {
    // A sleeping child has no live stream; static history is enough.
  }
}

watch(
  () => props.session.id,
  () => {
    void start();
  },
);

onMounted(() => {
  void start();
});

onUnmounted(() => {
  disposed = true;
  stopStream?.();
  stopStream = null;
});
</script>

<style lang="scss" scoped>
.child-card {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 8px 10px;
  margin-bottom: 8px;
}

.child-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.child-name {
  font-size: 13px;
  font-weight: 600;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.child-id {
  margin-top: 2px;
  font-family: monospace;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.child-error {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-color-danger);
}

.child-empty {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.child-message {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.5;
  display: flex;
  gap: 6px;

  .role {
    flex-shrink: 0;
    color: var(--el-text-color-secondary);
  }

  .text {
    min-width: 0;
    word-break: break-word;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
}
</style>
