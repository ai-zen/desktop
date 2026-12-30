<template>
  <div class="chat-panel">
    <div v-if="!chatStore.activeSessionId" class="empty-state">
      <el-icon :size="48" color="var(--el-text-color-secondary)"><ChatDotRound /></el-icon>
      <p class="empty-title">选择一个会话开始</p>
      <p class="empty-desc">从左侧选择会话，或点击「新建对话」开始新的对话</p>
    </div>

    <template v-else>
      <div class="chat-header">
        <div class="title-group">
          <span class="chat-title">{{ sessionName }}</span>
          <el-tag v-if="sessionStatus" size="small" :type="stateTagType">
            {{ sessionStatus.statusText }}
          </el-tag>
          <el-tag v-if="chatStore.view?.archived_at" size="small" type="info">存档</el-tag>
        </div>

        <div class="header-actions">
          <el-button size="small" plain @click="togglePanel('lineage')">血缘</el-button>
          <el-button size="small" plain @click="togglePanel('usage')">用量</el-button>
          <el-button size="small" plain @click="togglePanel('context')">上下文</el-button>
          <el-button
            v-if="chatStore.handingOff"
            size="small"
            type="warning"
            plain
            @click="handoffCancel"
          >
            取消交接
          </el-button>
          <el-dropdown trigger="click" @command="onMenuCommand">
            <el-button size="small" :icon="MoreFilled">更多</el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="rename">重命名</el-dropdown-item>
                <el-dropdown-item command="pin">
                  {{ chatStore.view?.pinned ? "取消置顶" : "置顶" }}
                </el-dropdown-item>
                <el-dropdown-item command="retitle">重新起名</el-dropdown-item>
                <el-dropdown-item divided command="handoff-self">交接（自己撰写）</el-dropdown-item>
                <el-dropdown-item command="handoff-summary">交接（摘要）</el-dropdown-item>
                <el-dropdown-item disabled>
                  自动交接：{{ autoHandoffLabel }}
                </el-dropdown-item>
                <el-dropdown-item command="auto-off">自动交接：关闭</el-dropdown-item>
                <el-dropdown-item command="auto-on">自动交接：开启</el-dropdown-item>
                <el-dropdown-item command="auto-smart">自动交接：智能</el-dropdown-item>
                <el-dropdown-item command="thresholds">设置交接阈值</el-dropdown-item>
                <el-dropdown-item divided command="reload">重新加载工作区</el-dropdown-item>
                <el-dropdown-item command="gc">清理空闲子会话</el-dropdown-item>
                <el-dropdown-item v-if="chatStore.alive" divided command="close">
                  关闭会话
                </el-dropdown-item>
                <el-dropdown-item v-else command="wake">唤醒会话</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>

      <div v-if="sidePanel !== null" class="side-panel">
        <div class="side-panel-head">
          <div class="side-panel-tabs">
            <el-button
              size="small"
              :type="sidePanel === 'lineage' ? 'primary' : 'default'"
              @click="sidePanel = 'lineage'"
            >
              血缘
            </el-button>
            <el-button
              size="small"
              :type="sidePanel === 'usage' ? 'primary' : 'default'"
              @click="sidePanel = 'usage'"
            >
              用量
            </el-button>
            <el-button
              size="small"
              :type="sidePanel === 'context' ? 'primary' : 'default'"
              @click="sidePanel = 'context'"
            >
              上下文
            </el-button>
          </div>
          <el-button text size="small" :icon="Close" @click="sidePanel = null" />
        </div>
        <div class="side-panel-body">
          <LineagePanel v-if="sidePanel === 'lineage'" @open="openChildSession" />
          <UsagePanel v-else-if="sidePanel === 'usage'" />
          <ContextPanel v-else-if="sidePanel === 'context'" />
        </div>
      </div>

      <div v-if="chatStore.notices.length > 0" class="notice-bar">
        <div
          v-for="notice in chatStore.notices"
          :key="notice.id"
          class="notice-item"
          :class="`is-${notice.level}`"
        >
          <span class="notice-text">{{ notice.message }}</span>
          <el-button text size="small" @click="dismissNotice(notice.id)">×</el-button>
        </div>
        <el-button text size="small" class="notice-clear" @click="clearNotices">
          清空会话通知
        </el-button>
      </div>

      <div v-if="chatStore.error || chatStore.statusError" class="error-banner">
        <el-alert
          type="error"
          :title="chatStore.error || chatStore.statusError"
          :closable="false"
          show-icon
        />
      </div>

      <div
        class="messages"
        ref="messagesRef"
        @scroll="onScroll"
      >
        <div v-show="hasOlder" class="load-older-hint">
          <span>{{ loadingOlder ? "正在加载更早消息…" : "上翻加载更早消息" }}</span>
        </div>

        <MessageBubble
          v-for="msg in items"
          :key="msg.id"
          :message="msg"
          :stream="chatStore.streamOf(msg.id)"
          :can-rewind="canRewind"
          @rewind="rewind"
        />

        <div v-if="chatStore.working || chatStore.handingOff" class="streaming-hint">
          <span class="dot"></span>
          {{ sessionStatus?.phase ?? sessionStatus?.statusText ?? "正在思考..." }}
        </div>
      </div>

      <FormPrompt
        v-if="activeForm"
        :form="activeForm"
        :submitting="formSubmitting"
        @answer="answerForm"
      />

      <div v-if="chatStore.inbox.length > 0" class="inbox-area">
        <div class="inbox-head">
          <span>排队区 {{ chatStore.inbox.length }}</span>
          <el-button text size="small" @click="clearInbox">清空队列</el-button>
        </div>
        <div v-for="entry in chatStore.inbox" :key="entry.message_id" class="inbox-row">
          <el-tag size="small" :type="entry.priority === 'high' ? 'warning' : 'info'">
            {{ entry.priority }}
          </el-tag>
          <span class="inbox-source">{{ sourceLabel(entry) }}</span>
          <span class="inbox-preview">{{ previewOf(entry) }}</span>
        </div>
        <div v-if="chatStore.outputPaused" class="inbox-hint">
          受理闸已关闭，队列中的消息不会被取用。
          <el-button type="primary" link size="small" @click="continueRun">继续执行</el-button>
        </div>
      </div>

      <div v-if="chatStore.asyncTasks.length > 0" class="async-tasks-line">
        <span>异步任务 {{ chatStore.asyncTasks.length }} 个</span>
        <span class="async-commands">
          {{ chatStore.asyncTasks.map((task) => task.command).join(" · ") }}
        </span>
      </div>

      <div class="input-area">
        <div class="input-toolbar">
          <el-select
            :model-value="currentModelId"
            size="small"
            class="model-select"
            placeholder="模型"
            :disabled="!chatStore.alive"
            @change="changeModel"
          >
            <el-option
              v-if="currentModelId && !modelOptionIds.includes(currentModelId)"
              :label="currentModelId"
              :value="currentModelId"
            />
            <el-option
              v-for="model in uiStore.textModels"
              :key="model.id"
              :label="model.name || model.id"
              :value="model.id"
            />
          </el-select>

          <el-select
            :model-value="thinkingValue"
            size="small"
            class="thinking-select"
            :disabled="!chatStore.alive || thinkingLevels.length === 0"
            @change="changeThinking"
          >
            <el-option label="思考档：跟随默认" value="" />
            <el-option
              v-for="level in thinkingLevels"
              :key="level"
              :label="`思考档：${effortLabel(level)}`"
              :value="level"
            />
          </el-select>

          <el-button
            size="small"
            :icon="Paperclip"
            plain
            :disabled="!chatStore.alive || chatStore.handingOff"
            @click="pickFiles"
          >
            图片
          </el-button>
          <el-button
            size="small"
            :type="chatStore.inputPaused ? 'warning' : 'default'"
            plain
            :disabled="!chatStore.alive"
            @click="toggleInputGate"
          >
            收信闸：{{ chatStore.inputPaused ? "关" : "开" }}
          </el-button>
          <el-button
            size="small"
            :type="chatStore.outputPaused ? 'warning' : 'default'"
            plain
            :disabled="!chatStore.alive"
            @click="toggleOutputGate"
          >
            受理闸：{{ chatStore.outputPaused ? "关" : "开" }}
          </el-button>
          <el-button
            v-if="chatStore.outputPaused || chatStore.pending"
            size="small"
            type="primary"
            plain
            :disabled="!chatStore.alive"
            @click="continueRun"
          >
            继续执行
          </el-button>
        </div>

        <div v-if="!chatStore.alive" class="wake-bar">
          <span>该会话当前未唤醒。</span>
          <el-button type="primary" size="small" :loading="waking" @click="wake">唤醒</el-button>
        </div>

        <div v-if="mentionVisible" class="mention-menu">
          <div v-if="mentionScanning" class="mention-hint">正在读取工作空间文件…</div>
          <template v-else>
            <div
              v-for="(entry, index) in mentionMatches"
              :key="entry.path"
              class="mention-item"
              :class="{ 'is-active': index === mentionIndex }"
              @mousedown.prevent="selectMention(index)"
            >
              <span class="mention-path">@{{ entry.path }}</span>
            </div>
          </template>
        </div>

        <div v-if="pendingAttachments.length > 0" class="attachment-strip">
          <div v-for="attachment in pendingAttachments" :key="attachment.key" class="attachment-chip">
            <img :src="previewOfAttachment(attachment)" class="attachment-thumb" :alt="attachment.name" />
            <span class="attachment-name">{{ attachment.name }}</span>
            <el-button text size="small" :icon="Close" @click="removeAttachment(attachment.key)" />
          </div>
        </div>

        <input
          ref="fileInputRef"
          type="file"
          accept="image/*"
          multiple
          class="file-input"
          @change="onFilesPicked"
        />

        <el-input
          ref="inputRef"
          v-model="inputText"
          type="textarea"
          :rows="3"
          :placeholder="inputPlaceholder"
          :disabled="!chatStore.alive || chatStore.handingOff"
          @keydown="onInputKeydown"
          @keyup="onComposerKeyup"
          @input="onComposerInput"
          @click="onComposerClick"
          @paste="onInputPaste"
          resize="none"
          class="chat-input"
        />

        <div class="input-footer">
          <div class="status-line">
            <template v-if="sessionStatus">
              <span>{{ sessionStatus.model.name }}</span>
              <span>上下文 {{ usageText }}</span>
              <span v-if="sessionStatus.rateText">{{ sessionStatus.rateText }}</span>
              <span v-if="sessionStatus.gatesText">{{ sessionStatus.gatesText }}</span>
            </template>
          </div>
          <div class="actions">
            <span class="hint">Enter 发送 · Shift+Enter 换行 · Ctrl+C 停止 · Ctrl+R 继续</span>
            <el-button
              v-if="chatStore.working"
              type="danger"
              plain
              :icon="VideoPause"
              @click="stop"
            >
              停止
            </el-button>
            <el-button
              type="primary"
              :icon="Promotion"
              :loading="sending"
              :disabled="!canSend || sending"
              @click="handleSend"
            >
              发送
            </el-button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  ChatDotRound,
  Close,
  MoreFilled,
  Paperclip,
  Promotion,
  VideoPause,
} from "@element-plus/icons-vue";

import MessageBubble from "./MessageBubble.vue";
import FormPrompt from "./FormPrompt.vue";
import LineagePanel from "./LineagePanel.vue";
import UsagePanel from "./UsagePanel.vue";
import ContextPanel from "./ContextPanel.vue";
import { errorText } from "../../apis/host.js";
import { assetApi, sessionApi, workspaceApi } from "../../apis/index.js";
import { MAX_ASSET_BYTES, assetDataUrl } from "../../lib/formatting.js";
import {
  extractMention,
  mentionInsertText,
  rankPaths,
  type Mention,
} from "../../lib/mention.js";
import {
  autoHandoffOf,
  effortLabel,
  inboxPreview,
  sessionLabel,
  sessionStatusOf,
  thresholdsOf,
} from "../../lib/status.js";
import type { Message } from "../../lib/sessionMirror.js";
import { useUiStore } from "../../stores/ui.js";
import { useSessionsStore } from "../../stores/sessions.js";
import { useWorkspaceStore } from "../../stores/workspace.js";
import { useChatStore } from "../../stores/chat.js";
import { useMessageWindow } from "../../composables/useMessageWindow.js";
import { useAutoScroll } from "../../composables/useAutoScroll.js";

const INITIAL_LOAD = 20;
const PAGE_SIZE = 20;
const MAX_LOADED = 200;
const LOAD_OLDER_TOP = 120;

const uiStore = useUiStore();
const sessionsStore = useSessionsStore();
const workspaceStore = useWorkspaceStore();
const chatStore = useChatStore();
const sidePanel = ref<"lineage" | "usage" | "context" | null>(null);

interface TextareaInput {
  textarea?: HTMLTextAreaElement;
  focus: () => void;
}

interface PendingAttachment {
  key: string;
  name: string;
  mime: string;
  size: number;
  base64: string;
}

interface FileEntry {
  path: string;
}

const inputText = ref("");
const inputRef = ref<TextareaInput | null>(null);
const fileInputRef = ref<HTMLInputElement | null>(null);
const messagesRef = ref<HTMLElement | null>(null);
const formSubmitting = ref(false);
const waking = ref(false);
const sending = ref(false);
const pendingAttachments = ref<PendingAttachment[]>([]);
const scroller = () => messagesRef.value;

const mention = ref<Mention | null>(null);
const mentionDismissed = ref(false);
const mentionFiles = ref<FileEntry[] | null>(null);
const mentionIndex = ref(0);
let mentionLoading = false;
let mentionLoadSeq = 0;

const mentionMatches = computed(() => {
  const active = mention.value;
  if (active === null || mentionFiles.value === null) return [];
  return rankPaths(active.query, mentionFiles.value);
});
const mentionScanning = computed(() => mention.value !== null && mentionFiles.value === null);
const mentionVisible = computed(
  () =>
    mention.value !== null &&
    !mentionDismissed.value &&
    (mentionScanning.value || mentionMatches.value.length > 0),
);

const activeId = computed(() => chatStore.activeSessionId);
const visibleMessages = computed<Message[]>(() => chatStore.messages.filter((m) => !m.hidden));
const sessionName = computed(() => {
  const view = chatStore.view;
  return view === null ? "会话" : sessionLabel(view);
});
const activeForm = computed(() => chatStore.forms[0] ?? null);

const definition = computed(() => uiStore.agentDocument(chatStore.view?.agent_id));
const definitionModelId = computed(() => {
  const value = definition.value?.["model_id"];
  return typeof value === "string" && value !== "" ? value : null;
});
const currentModelId = computed(
  () => chatStore.view?.model_id ?? definitionModelId.value ?? uiStore.defaultModel ?? "",
);
const modelOptionIds = computed(() => uiStore.textModels.map((model) => model.id));
const thinkingValue = computed(() => chatStore.view?.reasoning_level ?? "");

const sessionStatus = computed(() => {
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

const thinkingLevels = computed(() => sessionStatus.value?.thinking.levels ?? []);
const stateTagType = computed(() => {
  if (!chatStore.alive) return "info";
  if (chatStore.handingOff) return "warning";
  if (chatStore.snapshot?.status?.stopReason === "error") return "danger";
  if (chatStore.working) return "primary";
  if (chatStore.pending) return "warning";
  return "success";
});

const usageText = computed(() => {
  const status = sessionStatus.value;
  if (status === null) return "-";
  const last = status.last_tokens === null ? "-" : String(status.last_tokens);
  const total = status.total_tokens === null ? "-" : String(status.total_tokens);
  const context = status.context_window === null ? "" : ` / ${status.context_window}`;
  return `${last} · 累计 ${total}${context}`;
});

const canSend = computed(
  () =>
    chatStore.alive &&
    !chatStore.handingOff &&
    !chatStore.inputPaused &&
    (inputText.value.trim() !== "" || pendingAttachments.value.length > 0),
);

const inputPlaceholder = computed(() => {
  if (!chatStore.alive) return "会话未唤醒，点击「唤醒」后继续";
  if (chatStore.handingOff) return "交接进行中，暂不接受输入";
  if (chatStore.inputPaused) return "收信闸已关闭，打开后才能发送";
  if (chatStore.working) return "运行中输入会进入排队区；Enter 发送，Shift+Enter 换行";
  return "输入消息... (Enter 发送, Shift+Enter 换行)";
});

const autoHandoffLabel = computed(() => {
  const mode = autoHandoffOf(chatStore.view);
  return mode === "off" ? "关闭" : mode === "on" ? "开启" : "智能";
});

const canRewind = computed(
  () => chatStore.alive && !chatStore.working && !chatStore.handingOff && !chatStore.pending,
);

const { items, hasOlder, loadingOlder, resetToTail, loadOlder } = useMessageWindow(
  () => visibleMessages.value,
  scroller,
  { initialLoad: INITIAL_LOAD, pageSize: PAGE_SIZE, maxLoaded: MAX_LOADED },
);
const { scrollToBottom, alignToBottom, followIfNearBottom } = useAutoScroll(scroller);

watch(
  activeId,
  () => {
    resetToTail();
    alignToBottom();
    pendingAttachments.value = [];
    resetMentionFiles();
    inputText.value = "";
  },
  { immediate: true },
);

watch(
  () => chatStore.view?.workspace_id,
  () => {
    resetMentionFiles();
  },
);

watch(
  () => visibleMessages.value,
  () => followIfNearBottom(),
);
watch(
  () => visibleMessages.value.length,
  () => followIfNearBottom(),
);
const streamTick = computed(() => {
  const list = visibleMessages.value;
  const last = list[list.length - 1];
  if (last === undefined) return 0;
  const stream = chatStore.streamOf(last.id);
  return stream.text.length + stream.reasoning.length;
});
watch(streamTick, () => followIfNearBottom());
watch(
  () => chatStore.working,
  () => followIfNearBottom(),
);

function onScroll() {
  const el = scroller();
  if (el && el.scrollTop < LOAD_OLDER_TOP) void loadOlder();
}

let rateTimer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  rateTimer = setInterval(() => {
    if (chatStore.working) chatStore.sampleRate();
  }, 250);
});
onUnmounted(() => {
  if (rateTimer !== undefined) clearInterval(rateTimer);
});

async function handleSend() {
  const text = inputText.value.trim();
  const attachments = [...pendingAttachments.value];
  if ((text === "" && attachments.length === 0) || !canSend.value || sending.value) return;
  sending.value = true;
  try {
    const uploadedIds: string[] = [];
    const uploadedKeys = new Set<string>();
    for (const attachment of attachments) {
      try {
        const { asset } = await assetApi.upload({
          name: attachment.name,
          mime: attachment.mime,
          base64: attachment.base64,
          session_id: chatStore.activeSessionId,
        });
        uploadedIds.push(asset.id);
        uploadedKeys.add(attachment.key);
      } catch (error) {
        ElMessage.error(`上传「${attachment.name}」失败：${errorText(error)}`);
      }
    }
    if (text === "" && uploadedIds.length === 0) return;
    await chatStore.send(text, { asset_ids: uploadedIds });
    if (inputText.value.trim() === text) inputText.value = "";
    pendingAttachments.value = pendingAttachments.value.filter(
      (attachment) => !uploadedKeys.has(attachment.key),
    );
    scrollToBottom();
  } catch (error) {
    ElMessage.error(`发送失败：${errorText(error)}`);
  } finally {
    sending.value = false;
  }
}

function togglePanel(panel: "lineage" | "usage" | "context") {
  sidePanel.value = sidePanel.value === panel ? null : panel;
}

async function openChildSession(sessionId: string) {
  const session = sessionsStore.byId[sessionId];
  if (session === undefined) {
    ElMessage.error("该会话已不存在");
    return;
  }
  workspaceStore.setActive(session.workspace_id);
  try {
    await chatStore.openSession(session.id);
  } catch (error) {
    ElMessage.error(`打开会话失败：${errorText(error)}`);
  }
}

function previewOfAttachment(attachment: PendingAttachment): string {
  return assetDataUrl(attachment.mime, attachment.base64);
}

function pickFiles() {
  fileInputRef.value?.click();
}

let attachmentSequence = 0;

function addImageFiles(files: readonly File[]): Promise<void> {
  const jobs = files.map(async (file) => {
    if (!file.type.startsWith("image/")) {
      ElMessage.warning(`「${file.name || "剪贴板图片"}」不是图片，已忽略`);
      return;
    }
    if (file.size > MAX_ASSET_BYTES) {
      ElMessage.warning(`「${file.name || "图片"}」超过 4MB 上限，已忽略`);
      return;
    }
    const base64 = await readBase64(file);
    const key = `att-${Date.now()}-${++attachmentSequence}`;
    pendingAttachments.value = [
      ...pendingAttachments.value,
      {
        key,
        name: file.name === "" ? `pasted-${attachmentSequence}.png` : file.name,
        mime: file.type,
        size: file.size,
        base64,
      },
    ];
  });
  return Promise.all(jobs).then(() => undefined);
}

function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

async function onFilesPicked(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  await addImageFiles(files);
}

async function onInputPaste(event: ClipboardEvent) {
  const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
    file.type.startsWith("image/"),
  );
  if (files.length === 0) return;
  event.preventDefault();
  await addImageFiles(files);
}

function removeAttachment(key: string) {
  pendingAttachments.value = pendingAttachments.value.filter((attachment) => attachment.key !== key);
}

function resetMentionFiles() {
  mentionLoadSeq += 1;
  mentionLoading = false;
  mentionFiles.value = null;
  mention.value = null;
  mentionDismissed.value = false;
  mentionIndex.value = 0;
}

async function loadMentionFiles() {
  const workspaceId = chatStore.view?.workspace_id;
  if (workspaceId === undefined) {
    mentionFiles.value = [];
    return;
  }
  const seq = ++mentionLoadSeq;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let listed: { state: "scanning" | "ready"; files: string[] };
    try {
      listed = await workspaceApi.files(workspaceId);
    } catch (error) {
      console.warn(`无法读取工作空间文件：${errorText(error)}`);
      if (seq === mentionLoadSeq) mentionFiles.value = [];
      return;
    }
    if (seq !== mentionLoadSeq) return;
    if (listed.state === "ready") {
      mentionFiles.value = listed.files.map((path) => ({ path }));
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 500));
  }
  if (seq === mentionLoadSeq) mentionFiles.value = [];
}

function syncMentionFromDom() {
  if (inputRef.value?.textarea === undefined) return;
  const cursor = inputRef.value.textarea.selectionStart ?? inputText.value.length;
  const found = extractMention(inputText.value, cursor);
  mention.value = found;
  mentionIndex.value = 0;
  if (found === null) return;
  if (mentionFiles.value === null && !mentionLoading) {
    mentionLoading = true;
    void loadMentionFiles().finally(() => {
      mentionLoading = false;
    });
  }
}

function onComposerInput() {
  mentionDismissed.value = false;
  void nextTick(syncMentionFromDom);
}

function onComposerKeyup(event: KeyboardEvent) {
  if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
    mentionDismissed.value = false;
    syncMentionFromDom();
  }
}

function onComposerClick() {
  mentionDismissed.value = false;
  syncMentionFromDom();
}

function moveMention(step: number) {
  const count = mentionMatches.value.length;
  if (count === 0) return;
  mentionIndex.value = (mentionIndex.value + step + count) % count;
}

function selectMention(index: number) {
  const active = mention.value;
  const entries = mentionMatches.value;
  if (active === null || entries.length === 0) return;
  const entry = entries[Math.max(0, Math.min(index, entries.length - 1))];
  if (entry === undefined) return;
  const insert = mentionInsertText(entry.path);
  inputText.value = inputText.value.slice(0, active.start) + insert + inputText.value.slice(active.end);
  mention.value = null;
  mentionDismissed.value = true;
  mentionIndex.value = 0;
  const caret = active.start + insert.length;
  void nextTick(() => {
    const el = inputRef.value?.textarea;
    el?.focus();
    el?.setSelectionRange(caret, caret);
  });
}

async function stop() {
  try {
    await chatStore.cancel();
  } catch (error) {
    ElMessage.error(`停止失败：${errorText(error)}`);
  }
}

async function wake() {
  waking.value = true;
  try {
    await chatStore.wake();
    ElMessage.success("会话已唤醒");
  } catch (error) {
    ElMessage.error(`唤醒失败：${errorText(error)}`);
  } finally {
    waking.value = false;
  }
}

async function continueRun() {
  try {
    await chatStore.continueRun();
  } catch (error) {
    ElMessage.error(`继续执行失败：${errorText(error)}`);
  }
}

async function toggleInputGate() {
  try {
    await chatStore.gates({ input_paused: !chatStore.inputPaused });
  } catch (error) {
    ElMessage.error(`切换收信闸失败：${errorText(error)}`);
  }
}

async function toggleOutputGate() {
  try {
    await chatStore.gates({ output_paused: !chatStore.outputPaused });
  } catch (error) {
    ElMessage.error(`切换受理闸失败：${errorText(error)}`);
  }
}

async function clearInbox() {
  try {
    const cleared = await chatStore.clearInbox();
    ElMessage.success(`已清空 ${cleared} 条排队消息`);
  } catch (error) {
    ElMessage.error(`清空队列失败：${errorText(error)}`);
  }
}

async function changeModel(modelId: string) {
  try {
    await chatStore.setModel({ model_id: modelId });
  } catch (error) {
    ElMessage.error(`切换模型失败：${errorText(error)}`);
  }
}

async function changeThinking(level: string) {
  try {
    await chatStore.setModel({ reasoning_level: level === "" ? null : level });
  } catch (error) {
    ElMessage.error(`切换思考档失败：${errorText(error)}`);
  }
}

async function answerForm(answer: Parameters<typeof chatStore.answerForm>[1]) {
  const form = activeForm.value;
  if (form === null) return;
  formSubmitting.value = true;
  try {
    await chatStore.answerForm(form.id, answer);
  } catch (error) {
    ElMessage.error(`提交表单失败：${errorText(error)}`);
  } finally {
    formSubmitting.value = false;
  }
}

async function dismissNotice(id: string) {
  try {
    await chatStore.deleteNotice(id);
  } catch (error) {
    ElMessage.error(`删除通知失败：${errorText(error)}`);
  }
}

async function clearNotices() {
  try {
    await chatStore.clearNotices();
  } catch (error) {
    ElMessage.error(`清空通知失败：${errorText(error)}`);
  }
}

async function rewind(messageId: string) {
  try {
    await ElMessageBox.confirm(
      "撤回会删除该消息及其之后的内容，并把该消息的正文放回输入框。确定撤回？",
      "撤回到此处",
      { type: "warning", confirmButtonText: "撤回", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  try {
    const result = await chatStore.rewind(messageId);
    if (result.content !== "") inputText.value = result.content;
    ElMessage.success(`已撤回 ${result.removed} 条消息`);
  } catch (error) {
    ElMessage.error(`撤回失败：${errorText(error)}`);
  }
}

async function handoffStart(mode: "self" | "summary") {
  try {
    await chatStore.handoffStart(mode);
    ElMessage.info("已开始交接");
  } catch (error) {
    ElMessage.error(`交接失败：${errorText(error)}`);
  }
}

async function handoffCancel() {
  try {
    await chatStore.handoffCancel();
  } catch (error) {
    ElMessage.error(`取消交接失败：${errorText(error)}`);
  }
}

async function onMenuCommand(command: string) {
  try {
    switch (command) {
      case "rename": {
        const value = await ElMessageBox.prompt("输入新的会话名称", "重命名", {
          inputValue: sessionName.value,
          confirmButtonText: "确定",
          cancelButtonText: "取消",
        }).then((result) => result.value);
        await chatStore.rename(value);
        break;
      }
      case "pin": {
        const sessionId = chatStore.activeSessionId;
        const { session } = await sessionApi.pin(sessionId, !(chatStore.view?.pinned ?? false));
        sessionsStore.upsert(session);
        await chatStore.refreshActive();
        break;
      }
      case "retitle": {
        const name = await chatStore.retitle();
        if (name !== null) ElMessage.success(`已改名为「${name}」`);
        else ElMessage.info("模型没有给出新的名称");
        break;
      }
      case "handoff-self":
        await handoffStart("self");
        break;
      case "handoff-summary":
        await handoffStart("summary");
        break;
      case "auto-off":
        await chatStore.setAutoHandoff("off");
        ElMessage.success("自动交接已关闭");
        break;
      case "auto-on":
        await chatStore.setAutoHandoff("on");
        ElMessage.success("自动交接已开启");
        break;
      case "auto-smart":
        await chatStore.setAutoHandoff("smart");
        ElMessage.success("自动交接已设为智能");
        break;
      case "thresholds": {
        const current = thresholdsOf(chatStore.view);
        const result = await ElMessageBox.prompt(
          "输入「交接阈值,防护阈值」（token 数，留空表示恢复默认）",
          "设置阈值",
          {
            inputValue: `${current.handoff ?? ""},${current.guard ?? ""}`,
            confirmButtonText: "保存",
            cancelButtonText: "取消",
          },
        );
        const [handoffRaw, guardRaw] = result.value.split(",").map((part) => part.trim());
        const parseThreshold = (raw: string | undefined): number | null => {
          if (raw === undefined || raw === "") return null;
          const value = Number(raw);
          if (!Number.isFinite(value) || value < 0) throw new Error(`阈值不是有效数字：${raw}`);
          return value;
        };
        await chatStore.updateThresholds(parseThreshold(handoffRaw), parseThreshold(guardRaw));
        ElMessage.success("阈值已保存");
        break;
      }
      case "reload": {
        const report = await chatStore.reloadWorkspace();
        ElMessage.success(
          `已重新加载：${report.live ? "在线会话已刷新" : "当前没有运行中的会话"}` +
            (report.errors.length > 0 ? `（${report.errors.length} 条错误）` : ""),
        );
        break;
      }
      case "gc": {
        const { reclaimed } = await sessionApi.gc();
        ElMessage.success(`已回收 ${reclaimed} 个空闲子会话`);
        break;
      }
      case "close":
        await chatStore.closeSession();
        break;
      case "wake":
        await wake();
        break;
    }
  } catch (error) {
    if (isDialogCancel(error)) return;
    ElMessage.error(errorText(error));
  }
}

function isDialogCancel(error: unknown): boolean {
  const message = errorText(error);
  return message === "cancel" || message === "close";
}

function onInputKeydown(event: KeyboardEvent) {
  if (mentionVisible.value) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      moveMention(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if ((event.key === "Enter" || event.key === "Tab") && mentionMatches.value.length > 0) {
      event.preventDefault();
      selectMention(mentionIndex.value);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      mentionDismissed.value = true;
      return;
    }
  }
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    void handleSend();
    return;
  }
  const ctrl = event.ctrlKey || event.metaKey;
  if (ctrl && (event.key === "c" || event.key === "C")) {
    if (!chatStore.working) return;
    const target = event.target as HTMLTextAreaElement | null;
    const hasSelection = target !== null && target.selectionStart !== target.selectionEnd;
    if (hasSelection) return;
    event.preventDefault();
    void stop();
    return;
  }
  if (ctrl && (event.key === "r" || event.key === "R")) {
    if (!chatStore.outputPaused) return;
    event.preventDefault();
    void continueRun();
    return;
  }
  if (event.key === "Escape") {
    if (chatStore.handingOff) {
      event.preventDefault();
      void handoffCancel();
    } else if (chatStore.working) {
      event.preventDefault();
      void stop();
    } else if (inputText.value !== "") {
      event.preventDefault();
      inputText.value = "";
    }
  }
}

function sourceLabel(entry: { source?: { kind: string; label?: string } }): string {
  const source = entry.source;
  if (source === undefined || source.kind === "user") return "user";
  return source.label ?? source.kind;
}

function previewOf(entry: { content: string | unknown[] }): string {
  return inboxPreview(entry);
}
</script>

<style lang="scss" scoped>
.chat-panel {
  flex: 1;
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--el-bg-color-page);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  overflow: hidden;
}

.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--el-text-color-secondary);

  .empty-title {
    font-size: 18px;
    font-weight: 600;
    margin: 0;
  }

  .empty-desc {
    font-size: 14px;
    margin: 0;
    max-width: 320px;
    text-align: center;
    line-height: 1.6;
  }
}

.chat-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--el-border-color);
  background-color: var(--el-bg-color);

  .title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .chat-title {
    font-size: 15px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.side-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 360px;
  z-index: 20;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  border-left: 1px solid var(--el-border-color);
  box-shadow: var(--el-box-shadow-light);
}

.side-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.side-panel-tabs {
  display: flex;
  gap: 6px;
}

.side-panel-body {
  flex: 1;
  overflow-y: auto;
  padding: 10px 12px;
}

.notice-bar {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 16px;
  border-bottom: 1px solid var(--el-border-color);
  background: var(--el-fill-color-lighter);
  max-height: 120px;
  overflow-y: auto;
}

.notice-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  line-height: 1.6;

  &.is-info {
    color: var(--el-text-color-regular);
  }
  &.is-success {
    color: var(--el-color-success);
  }
  &.is-warning {
    color: var(--el-color-warning-dark-2);
  }
  &.is-error {
    color: var(--el-color-danger);
  }
}

.notice-clear {
  align-self: flex-end;
}

.error-banner {
  padding: 8px 16px 0;
}

.messages {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: relative;
  overflow-anchor: none;
}

.load-older-hint {
  align-self: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  padding: 4px 0;
}

.streaming-hint {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  align-self: flex-start;
  font-size: 13px;
  color: var(--el-text-color-secondary);

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--el-color-primary);
    animation: blink 1.2s infinite;
  }
}

@keyframes blink {
  0%,
  100% {
    opacity: 0.2;
  }
  50% {
    opacity: 1;
  }
}

.inbox-area {
  margin: 0 20px 10px;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-bg-color);

  .inbox-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 6px;
  }

  .inbox-row {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    padding: 3px 0;
  }

  .inbox-source {
    color: var(--el-text-color-secondary);
    flex-shrink: 0;
  }

  .inbox-preview {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .inbox-hint {
    margin-top: 6px;
    font-size: 12px;
    color: var(--el-color-warning-dark-2);
  }
}

.async-tasks-line {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 20px 10px;
  padding: 5px 12px;
  border-left: 3px solid var(--el-color-primary);
  background: var(--el-fill-color-light);
  border-radius: 4px;
  font-size: 12px;

  .async-commands {
    color: var(--el-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.input-area {
  padding: 10px 20px 16px;
  border-top: 1px solid var(--el-border-color);
  background-color: var(--el-bg-color);
}

.input-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;

  .model-select {
    width: 190px;
  }

  .thinking-select {
    width: 170px;
  }
}

.file-input {
  display: none;
}

.mention-menu {
  max-height: 220px;
  overflow-y: auto;
  margin-bottom: 8px;
  padding: 4px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
}

.mention-item {
  padding: 5px 10px;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;

  &:hover,
  &.is-active {
    background: rgba(var(--el-color-primary-rgb), 0.12);
    color: var(--el-color-primary);
  }
}

.mention-path {
  font-family: monospace;
}

.mention-hint {
  padding: 6px 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.attachment-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}

.attachment-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 240px;
  padding: 4px 6px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-fill-color-light);
}

.attachment-thumb {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: 4px;
}

.attachment-name {
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wake-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  font-size: 12px;
}

.chat-input {
  :deep(.el-textarea__inner) {
    background-color: var(--el-fill-color);
    border-color: var(--el-border-color);
    border-radius: 8px;
    padding: 12px 16px;
    font-size: 14px;
    line-height: 1.6;
  }
}

.input-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;

  .status-line {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .hint {
    font-size: 12px;
    color: var(--el-text-color-secondary);
  }
}
</style>
