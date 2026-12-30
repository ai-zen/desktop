<template>
  <div class="message" :class="[roleClass, { 'is-deprecated': message.omit === true }]">
    <div class="avatar">
      <el-icon v-if="isUser" :size="18" color="var(--el-color-success)"><User /></el-icon>
      <el-icon v-else :size="18" color="var(--el-color-primary)"><ChatDotRound /></el-icon>
    </div>

    <div class="bubble">
      <span v-if="message.omit === true" class="deprecated-tag">已作废</span>

      <div v-if="isSystem" class="system-text">{{ contentText }}</div>

      <template v-else>
        <div v-if="reasoning || showReasoning" class="fold-section">
          <button class="fold-toggle" @click="toggleThinking">
            <el-icon :size="12"><ArrowRight v-if="!showThinking" /><ArrowDown v-else /></el-icon>
            <span>思考过程</span>
          </button>
          <div v-show="showThinking" class="thinking">{{ reasoning || "（无内容）" }}</div>
        </div>

        <div v-if="toolCalls.length > 0" class="fold-section">
          <button class="fold-toggle" @click="toggleTools">
            <el-icon :size="12"><ArrowRight v-if="!showTools" /><ArrowDown v-else /></el-icon>
            <span>工具调用 ({{ toolCalls.length }})</span>
          </button>
          <div v-show="showTools" class="tool-calls">
            <div v-for="(tool, index) in toolCalls" :key="index" class="tool-call">
              <span class="tool-name">{{ tool.function?.name ?? "工具" }}</span>
              <pre class="tool-args">{{ tool.function?.arguments }}</pre>
            </div>
          </div>
        </div>

        <div v-if="isTool" class="fold-section">
          <button class="fold-toggle" @click="toggleToolResult">
            <el-icon :size="12"><ArrowRight v-if="!showToolResult" /><ArrowDown v-else /></el-icon>
            <span>工具结果</span>
          </button>
          <div v-show="showToolResult" class="tool-result">{{ contentText || "（空）" }}</div>
        </div>

        <template v-if="!isTool">
          <MarkdownContent v-if="isAssistant && contentText !== ''" :content="contentText" />
          <div v-else-if="!isAssistant && contentText !== ''" class="content">
            <span v-if="sourceLabel" class="source-tag">{{ sourceLabel }}</span>
            <span v-html="contentHtml"></span>
          </div>
          <MessageAssets v-if="assetSections.length > 0" :sections="assetSections" />
        </template>

        <div v-if="isError" class="error-bar">
          <el-icon :size="14"><WarningFilled /></el-icon>
          <span class="error-text">{{ errorText }}</span>
        </div>

        <div v-if="isUser && canRewind" class="message-actions">
          <el-button size="small" text :icon="RefreshLeft" @click="$emit('rewind', message.id)">
            撤回至此
          </el-button>
        </div>
      </template>
    </div>

    <span v-if="statusMeta" class="status-badge" :class="`is-${statusMeta.type}`">
      <el-icon :size="16" :class="{ 'is-loading': statusMeta.type === 'writing' }">
        <component :is="statusMeta.icon" />
      </el-icon>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  ArrowRight,
  ArrowDown,
  User,
  ChatDotRound,
  WarningFilled,
  Loading,
  RemoveFilled,
  RefreshLeft,
} from "@element-plus/icons-vue";

import MarkdownContent from "@/components/MarkdownContent.vue";
import MessageAssets from "@/components/MessageAssets.vue";
import { assetSectionsOf } from "../../lib/formatting.js";
import type { Message, MessageStream } from "../../lib/sessionMirror.js";
import { displayContent, displayReasoning, isInFlight } from "../../lib/status.js";

const props = defineProps<{
  message: Message;
  stream?: MessageStream;
  canRewind?: boolean;
}>();
defineEmits<{ rewind: [messageId: string] }>();

const showThinking = ref(false);
const showTools = ref(false);
const showToolResult = ref(false);
const thinkingTouched = ref(false);
const toolsTouched = ref(false);
const toolResultTouched = ref(false);

function toggleThinking() {
  showThinking.value = !showThinking.value;
  thinkingTouched.value = true;
}
function toggleTools() {
  showTools.value = !showTools.value;
  toolsTouched.value = true;
}
function toggleToolResult() {
  showToolResult.value = !showToolResult.value;
  toolResultTouched.value = true;
}

watch(
  () => props.message.status,
  (status) => {
    const active = status === "writing" || status === "pending";
    if (active) {
      if (!thinkingTouched.value) showThinking.value = true;
      if (!toolsTouched.value) showTools.value = true;
      if (!toolResultTouched.value) showToolResult.value = true;
    } else {
      if (!thinkingTouched.value) showThinking.value = false;
      if (!toolsTouched.value) showTools.value = false;
      if (!toolResultTouched.value) showToolResult.value = false;
    }
  },
  { immediate: true },
);

const roleClass = computed(() => {
  if (props.message.role === "user") return "user";
  if (props.message.role === "system") return "system";
  return "assistant";
});
const isUser = computed(() => props.message.role === "user");
const isSystem = computed(() => props.message.role === "system");
const isTool = computed(() => props.message.role === "tool");
const isAssistant = computed(() => !isUser.value && !isSystem.value && !isTool.value);
const isError = computed(() => props.message.status === "error");
const showReasoning = computed(() => isInFlight(props.message));

const contentText = computed(() => displayContent(props.message, props.stream));
const reasoning = computed(() => displayReasoning(props.message, props.stream));
const toolCalls = computed(() => props.message.tool_calls ?? []);
const assetSections = computed(() => assetSectionsOf(props.message.content));

const sourceLabel = computed(() => {
  const source = props.message.source;
  if (source === undefined || source.kind === "user") return "";
  return source.kind === "agent"
    ? `来自 ${source.label}`
    : source.kind === "system"
      ? source.label
      : source.label;
});

const errorText = computed(() => {
  const error = props.message.error;
  if (error !== undefined) return error.message;
  return contentText.value || "发生错误";
});

const statusMeta = computed(() => {
  const status = props.message.status;
  if (status === "writing" || status === "pending") return { type: "writing", icon: Loading };
  if (status === "abort") return { type: "aborted", icon: RemoveFilled };
  if (status === "error") return { type: "error", icon: WarningFilled };
  return null;
});

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const contentHtml = computed(() => escapeHtml(contentText.value).replace(/\n/g, "<br>"));
</script>

<style lang="scss" scoped>
.message {
  display: flex;
  gap: 12px;
  max-width: 85%;
  align-self: flex-start;

  &.user {
    align-self: flex-end;
    flex-direction: row-reverse;

    .avatar {
      background: rgba(var(--el-color-success-rgb), 0.12);
    }

    .bubble {
      background: var(--el-color-primary);
      color: #fff;
      border-radius: 12px 4px 12px 12px;
    }
  }

  &.assistant {
    .avatar {
      background: rgba(var(--el-color-primary-rgb), 0.12);
    }

    .bubble {
      background: var(--el-fill-color);
      border: 1px solid var(--el-border-color);
      border-radius: 4px 12px 12px 12px;
    }
  }

  &.system {
    align-self: center;
    max-width: 90%;
    align-items: flex-start;

    .avatar {
      margin-top: calc(2px + 12px * 1.6 / 2 - 36px / 2 + 1px);
    }

    .bubble {
      background: transparent;
      border: none;
      padding: 0;
    }
  }
}

.message.is-deprecated {
  opacity: 0.55;

  .bubble {
    border-style: dashed;
  }
}

.deprecated-tag {
  display: inline-flex;
  align-items: center;
  margin-bottom: 6px;
  padding: 1px 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  font-size: 11px;
  line-height: 18px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}

.avatar {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.bubble {
  position: relative;
  padding: 10px 16px;
  line-height: 1.6;
  font-size: 14px;
  min-width: 0;
}

.status-badge {
  align-self: flex-end;
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  margin-left: 4px;
  line-height: 1;
  opacity: 0.55;

  &.is-writing {
    color: var(--el-color-primary);
  }
  &.is-aborted {
    color: var(--el-text-color-secondary);
  }
  &.is-error {
    color: var(--el-color-danger);
  }

  .el-icon.is-loading {
    animation: status-rotate 1.2s linear infinite;
  }
}

@keyframes status-rotate {
  to {
    transform: rotate(360deg);
  }
}

.content {
  word-break: break-word;
  white-space: pre-wrap;
}

.source-tag {
  display: inline-block;
  margin-right: 6px;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 11px;
  background: rgba(255, 255, 255, 0.25);
}

.fold-section {
  margin-bottom: 8px;

  .fold-toggle {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border: none;
    background: var(--el-fill-color-light);
    border-radius: 4px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    cursor: pointer;

    &:hover {
      color: var(--el-color-primary);
    }
  }

  .thinking {
    margin-top: 6px;
    padding: 8px 10px;
    background: var(--el-fill-color-light);
    border-left: 2px solid var(--el-color-primary-light-5);
    border-radius: 4px;
    font-size: 13px;
    color: var(--el-text-color-secondary);
    white-space: pre-wrap;
  }

  .tool-calls {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;

    .tool-call {
      background: var(--el-fill-color-light);
      border-radius: 4px;
      padding: 6px 10px;

      .tool-name {
        font-size: 12px;
        font-weight: 600;
        color: var(--el-color-primary);
      }

      .tool-args {
        margin: 4px 0 0 0;
        font-size: 12px;
        white-space: pre-wrap;
        word-break: break-all;
        color: var(--el-text-color-regular);
      }
    }
  }

  .tool-result {
    margin-top: 6px;
    padding: 8px 10px;
    background: var(--el-fill-color-light);
    border-left: 2px solid var(--el-color-warning-light-5);
    border-radius: 4px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-text-color-regular);
    white-space: pre-wrap;
    word-break: break-all;
    max-height: 200px;
    overflow-y: auto;
  }
}

.system-text {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  padding: 2px 12px;
  border-radius: 6px;
}

.error-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 10px;
  background: var(--el-color-danger-light-9);
  border-radius: 4px;
  color: var(--el-color-danger);

  .error-text {
    flex: 1;
    font-size: 13px;
  }
}

.message-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 4px;
}
</style>
