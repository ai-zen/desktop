<template>
  <el-aside width="300px" class="sidebar">
    <div class="search-box">
      <el-input
        v-model="searchKeyword"
        size="small"
        :prefix-icon="Search"
        placeholder="搜索会话与消息"
        clearable
        @keyup.enter="runSearch"
      />
    </div>

    <div class="attention-bar" @click="showAttention = true">
      <el-icon :size="15"><Bell /></el-icon>
      <span class="attention-label">需要你</span>
      <span v-if="attentionStore.pendingCount > 0" class="attention-badge">
        {{ attentionStore.pendingCount }}
      </span>
    </div>

    <div class="section">
      <template v-if="searchActive">
        <div v-if="searchLoading" class="tree-empty">正在搜索…</div>
        <div v-else-if="searchError" class="tree-empty">{{ searchError }}</div>
        <template v-else>
          <div v-if="sessionHits.length > 0" class="search-group">
            <div class="section-title"><span>会话 {{ sessionHits.length }}</span></div>
            <div
              v-for="hit in sessionHits"
              :key="hit.id"
              class="search-row"
              @click="openSearchSession(hit.id)"
            >
              <span class="row-text">{{ sessionLabel(hit) }}</span>
            </div>
          </div>
          <div v-if="messageHits.length > 0" class="search-group">
            <div class="section-title"><span>消息 {{ messageHits.length }}</span></div>
            <div
              v-for="hit in messageHits"
              :key="hit.message_id"
              class="search-row message-hit"
              @click="openSearchSession(hit.session_id)"
            >
              <span class="search-snippet">{{ hit.snippet }}</span>
              <span class="search-session">{{ hit.session_name }}</span>
            </div>
          </div>
          <div v-if="sessionHits.length === 0 && messageHits.length === 0" class="tree-empty">
            没有匹配结果
          </div>
        </template>
      </template>

      <template v-else>
      <div class="section-title">
        <span>工作空间</span>
        <el-tooltip content="新建工作空间" placement="top" effect="light">
          <el-button :icon="Plus" size="small" text @click="showAddWorkspace = true" />
        </el-tooltip>
      </div>

      <div v-if="workspaceStore.workspaces.length === 0" class="tree-empty">暂无工作空间</div>

      <div
        v-for="workspace in workspaceStore.workspaces"
        :key="workspace.id"
        class="workspace-block"
      >
        <div
          class="workspace-row"
          :class="{ 'is-active': workspace.id === workspaceStore.activeWorkspaceId }"
          @click="workspaceStore.setActive(workspace.id)"
          @contextmenu.prevent="openWorkspaceMenu($event, workspace)"
        >
          <el-icon :size="16"><FolderOpened /></el-icon>
          <span class="row-text">{{ workspace.name }}</span>
          <span class="row-meta">{{ sessionsStore.ofWorkspace(workspace.id).length }}</span>
        </div>
        <div
          v-for="session in sessionsStore.ofWorkspace(workspace.id)"
          :key="session.id"
          class="session-row"
          :class="{ 'is-active': session.id === chatStore.activeSessionId }"
          :title="workspace.cwd"
          @click="openSession(session)"
          @contextmenu.prevent="openSessionMenu($event, session)"
        >
          <el-icon :size="14">
            <Star v-if="session.pinned" />
            <ChatDotRound v-else />
          </el-icon>
          <span class="row-text">{{ sessionLabel(session) }}</span>
          <span class="row-meta">
            <span v-if="session.alive && session.state !== 'idle'" class="running-dot" title="运行中" />
            <span v-if="session.queued > 0" :title="`排队 ${session.queued}`">{{ session.queued }}</span>
            <span v-if="session.handing_off" title="交接中">⇄</span>
          </span>
        </div>
      </div>
      </template>
    </div>

    <div class="sidebar-footer">
      <el-button
        type="primary"
        :icon="ChatLineSquare"
        class="new-chat-btn"
        :disabled="!workspaceStore.activeWorkspaceId"
        @click="showNewChat = true"
      >
        新建对话
      </el-button>
      <el-button text :icon="Setting" class="settings-btn" @click="openSettings">设置</el-button>
    </div>

    <el-dialog v-model="showAddWorkspace" title="新建工作空间" width="420px" :close-on-click-modal="false">
      <el-form :model="wsForm" label-width="64px" @submit.prevent>
        <el-form-item label="名称">
          <el-input v-model="wsForm.name" placeholder="选填，默认使用文件夹名称" />
        </el-form-item>
        <el-form-item label="目录">
          <el-input v-model="wsForm.cwd" placeholder="选填，默认使用桌面">
            <template #append>
              <el-button :icon="Folder" @click="pickWorkspaceDir">选择</el-button>
            </template>
          </el-input>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showAddWorkspace = false">取消</el-button>
        <el-button type="primary" :loading="adding" @click="confirmAddWorkspace">确定</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="showRename" title="重命名" width="400px" :close-on-click-modal="false">
      <el-form label-width="64px" @submit.prevent>
        <el-form-item label="名称" required>
          <el-input v-model="renameName" @keyup.enter="confirmRename" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showRename = false">取消</el-button>
        <el-button
          type="primary"
          :disabled="!renameName.trim()"
          :loading="renaming"
          @click="confirmRename"
        >
          确定
        </el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="showDelete" title="删除确认" width="380px" :close-on-click-modal="false">
      <div class="delete-warning">
        <el-icon :size="20" color="var(--el-color-warning)"><WarningFilled /></el-icon>
        <span v-if="deleteTarget?.kind === 'workspace'">
          确定删除工作空间「<strong>{{ deleteTarget.workspace.name }}</strong>」？其全部会话将一并删除。
        </span>
        <span v-else>
          确定删除会话「<strong>{{ deleteSessionName }}</strong>」？消息与素材一并删除。
        </span>
      </div>
      <template #footer>
        <el-button @click="showDelete = false">取消</el-button>
        <el-button type="danger" :loading="deleting" @click="confirmDelete">删除</el-button>
      </template>
    </el-dialog>

    <NewChatDialog v-model="showNewChat" />

    <el-dialog v-model="showAttention" title="需要你" width="560px">
      <div class="attention-actions">
        <el-button size="small" @click="attentionStore.refresh()">刷新</el-button>
        <el-button size="small" @click="clearAttentionNotices">清空通知</el-button>
      </div>
      <div v-if="attentionStore.items.length === 0" class="tree-empty">当前没有需要你处理的事项</div>
      <div
        v-for="item in attentionStore.items"
        :key="item.id"
        class="attention-item"
        :class="[`is-${item.level}`, { 'is-silent': item.silent === true }]"
        @click="openAttentionItem(item)"
      >
        <div class="attention-item-head">
          <el-tag size="small" :type="attentionTagType(item.level)">{{ item.title }}</el-tag>
          <span v-if="item.session_name" class="attention-session">{{ item.session_name }}</span>
          <span v-if="item.silent === true" class="attention-session">当前会话</span>
          <el-button
            v-if="item.kind === 'notice'"
            text
            size="small"
            class="attention-dismiss"
            @click.stop="dismissAttentionItem(item.id)"
          >
            ×
          </el-button>
        </div>
        <div class="attention-detail">{{ item.detail }}</div>
      </div>
    </el-dialog>

    <teleport to="body">
      <div
        v-if="ctxMenu.visible"
        class="context-menu"
        :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }"
        @click.stop
        @contextmenu.prevent.stop
      >
        <template v-if="ctxMenu.target?.kind === 'workspace'">
          <div class="context-menu-item" @click="ctxNewChat">
            <el-icon :size="14"><ChatLineSquare /></el-icon><span>新建对话</span>
          </div>
          <div class="context-menu-item" @click="ctxRename">
            <el-icon :size="14"><Edit /></el-icon><span>重命名</span>
          </div>
          <div class="context-menu-item" @click="ctxReload">
            <el-icon :size="14"><Refresh /></el-icon><span>重新加载</span>
          </div>
          <div class="context-menu-item danger" @click="ctxDelete">
            <el-icon :size="14"><Delete /></el-icon><span>删除</span>
          </div>
        </template>
        <template v-else-if="ctxMenu.target?.kind === 'session'">
          <div class="context-menu-item" @click="ctxRename">
            <el-icon :size="14"><Edit /></el-icon><span>重命名</span>
          </div>
          <div class="context-menu-item" @click="ctxPin">
            <el-icon :size="14"><Star /></el-icon>
            <span>{{ ctxMenu.target.session?.pinned ? "取消置顶" : "置顶" }}</span>
          </div>
          <div class="context-menu-item" @click="ctxRetitle">
            <el-icon :size="14"><MagicStick /></el-icon><span>重新起名</span>
          </div>
          <div class="context-menu-item danger" @click="ctxDelete">
            <el-icon :size="14"><Delete /></el-icon><span>删除</span>
          </div>
        </template>
      </div>
    </teleport>
  </el-aside>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import {
  Plus,
  FolderOpened,
  Folder,
  ChatDotRound,
  ChatLineSquare,
  Setting,
  WarningFilled,
  Edit,
  Delete,
  Star,
  MagicStick,
  Refresh,
  Search,
  Bell,
} from "@element-plus/icons-vue";
import type { AttentionItem } from "@ai-zen/desktop-shared";
import type { SearchHit, SessionView, SessionWireRow, WorkspaceRow } from "@ai-zen/agents-sdk";

import NewChatDialog from "./NewChatDialog.vue";
import { errorText } from "../../apis/host.js";
import { searchApi, sessionApi } from "../../apis/index.js";
import { useAttentionStore } from "../../stores/attention.js";
import { sessionLabel } from "../../lib/status.js";
import { useWorkspaceStore } from "../../stores/workspace.js";
import { useSessionsStore } from "../../stores/sessions.js";
import { useChatStore } from "../../stores/chat.js";
import { useUiStore } from "../../stores/ui.js";

type CtxTarget =
  | { kind: "workspace"; workspace: WorkspaceRow }
  | { kind: "session"; session: SessionView };

const workspaceStore = useWorkspaceStore();
const sessionsStore = useSessionsStore();
const chatStore = useChatStore();
const uiStore = useUiStore();
const attentionStore = useAttentionStore();

const showAddWorkspace = ref(false);
const showAttention = ref(false);
const wsForm = reactive({ name: "", cwd: "" });
const adding = ref(false);

const showRename = ref(false);
const renameTarget = ref<CtxTarget | null>(null);
const renameName = ref("");
const renaming = ref(false);

const showDelete = ref(false);
const deleteTarget = ref<CtxTarget | null>(null);
const deleting = ref(false);

const showNewChat = ref(false);

const searchKeyword = ref("");
const searchLoading = ref(false);
const searchError = ref("");
const sessionHits = ref<SessionWireRow[]>([]);
const messageHits = ref<SearchHit[]>([]);
const searchActive = computed(() => searchKeyword.value.trim() !== "");
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let searchSeq = 0;

watch(searchKeyword, (value) => {
  if (searchTimer !== undefined) clearTimeout(searchTimer);
  if (value.trim() === "") {
    searchSeq += 1;
    searchLoading.value = false;
    searchError.value = "";
    sessionHits.value = [];
    messageHits.value = [];
    return;
  }
  searchTimer = setTimeout(() => void runSearch(), 300);
});

async function runSearch() {
  const keyword = searchKeyword.value.trim();
  if (keyword === "") return;
  const seq = ++searchSeq;
  searchLoading.value = true;
  searchError.value = "";
  try {
    const [sessions, messages] = await Promise.all([
      searchApi.sessions({ keyword, limit: 20 }),
      searchApi.messages({ keyword, limit: 20 }),
    ]);
    if (seq !== searchSeq) return;
    sessionHits.value = sessions.sessions;
    messageHits.value = messages.messages;
  } catch (error) {
    if (seq !== searchSeq) return;
    sessionHits.value = [];
    messageHits.value = [];
    searchError.value = `搜索失败：${errorText(error)}`;
  } finally {
    if (seq === searchSeq) searchLoading.value = false;
  }
}

async function openSearchSession(sessionId: string) {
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

const deleteSessionName = computed(() =>
  deleteTarget.value?.kind === "session" ? sessionLabel(deleteTarget.value.session) : "",
);

const ctxMenu = reactive({
  visible: false,
  x: 0,
  y: 0,
  target: null as CtxTarget | null,
});

function openSettings() {
  uiStore.setView("settings");
}

function attentionTagType(level: AttentionItem["level"]): "info" | "success" | "warning" | "danger" {
  if (level === "error") return "danger";
  if (level === "warning") return "warning";
  if (level === "success") return "success";
  return "info";
}

async function openAttentionItem(item: AttentionItem): Promise<void> {
  if (item.session_id === null) return;
  showAttention.value = false;
  await openSearchSession(item.session_id);
}

async function dismissAttentionItem(id: string): Promise<void> {
  const noticeId = id.startsWith("notice:") ? id.slice("notice:".length) : id;
  try {
    await attentionStore.dismiss(noticeId);
  } catch (error) {
    ElMessage.error(`删除通知失败：${errorText(error)}`);
  }
}

async function clearAttentionNotices(): Promise<void> {
  try {
    await attentionStore.clearNotices();
    ElMessage.success("已清空通知");
  } catch (error) {
    ElMessage.error(`清空通知失败：${errorText(error)}`);
  }
}

async function openSession(session: SessionView) {
  workspaceStore.setActive(session.workspace_id);
  try {
    await chatStore.openSession(session.id);
  } catch (error) {
    ElMessage.error(`打开会话失败：${errorText(error)}`);
  }
}

async function pickWorkspaceDir() {
  const dir = await window.electronAPI.selectDirectory();
  if (dir) wsForm.cwd = dir;
}

async function confirmAddWorkspace() {
  adding.value = true;
  try {
    await workspaceStore.create({ name: wsForm.name, cwd: wsForm.cwd });
    wsForm.name = "";
    wsForm.cwd = "";
    showAddWorkspace.value = false;
  } catch (error) {
    ElMessage.error(`新建工作空间失败：${errorText(error)}`);
  } finally {
    adding.value = false;
  }
}

function openWorkspaceMenu(event: MouseEvent, workspace: WorkspaceRow) {
  showCtx(event, 4, { kind: "workspace", workspace });
}

function openSessionMenu(event: MouseEvent, session: SessionView) {
  showCtx(event, 4, { kind: "session", session });
}

function showCtx(event: MouseEvent, items: number, target: CtxTarget) {
  const menuW = 150;
  const menuH = items * 34 + 8;
  ctxMenu.x = Math.min(event.clientX, window.innerWidth - menuW);
  ctxMenu.y = Math.min(event.clientY, window.innerHeight - menuH);
  ctxMenu.target = target;
  ctxMenu.visible = true;
}

function closeCtx() {
  ctxMenu.visible = false;
  ctxMenu.target = null;
}

function ctxNewChat() {
  if (ctxMenu.target?.kind === "workspace") {
    workspaceStore.setActive(ctxMenu.target.workspace.id);
  }
  showNewChat.value = true;
  closeCtx();
}

function ctxRename() {
  const target = ctxMenu.target;
  if (target === null) return;
  renameTarget.value = target;
  renameName.value =
    target.kind === "workspace" ? target.workspace.name : sessionLabel(target.session);
  showRename.value = true;
  closeCtx();
}

function ctxDelete() {
  deleteTarget.value = ctxMenu.target;
  showDelete.value = true;
  closeCtx();
}

async function ctxReload() {
  const target = ctxMenu.target;
  closeCtx();
  if (target?.kind !== "workspace") return;
  try {
    const report = await workspaceStore.reload(target.workspace.id);
    ElMessage.success(
      `已重新加载：${report.live ? "在线会话已刷新" : "当前没有运行中的会话"}` +
        (report.errors.length > 0 ? `（${report.errors.length} 条错误）` : ""),
    );
  } catch (error) {
    ElMessage.error(`重新加载失败：${errorText(error)}`);
  }
}

async function ctxPin() {
  const target = ctxMenu.target;
  closeCtx();
  if (target?.kind !== "session") return;
  try {
    const { session } = await sessionApi.pin(target.session.id, !target.session.pinned);
    sessionsStore.upsert(session);
  } catch (error) {
    ElMessage.error(`置顶失败：${errorText(error)}`);
  }
}

async function ctxRetitle() {
  const target = ctxMenu.target;
  closeCtx();
  if (target?.kind !== "session") return;
  try {
    const { session, why } = await sessionApi.retitle(target.session.id);
    sessionsStore.upsert(session);
    if (why !== undefined) ElMessage.info("模型没有给出新的名称");
  } catch (error) {
    ElMessage.error(`重新起名失败：${errorText(error)}`);
  }
}

async function confirmRename() {
  const name = renameName.value.trim();
  const target = renameTarget.value;
  if (name === "" || target === null) return;
  renaming.value = true;
  try {
    if (target.kind === "workspace") {
      await workspaceStore.rename(target.workspace.id, name);
    } else {
      const { session } = await sessionApi.rename(target.session.id, name);
      sessionsStore.upsert(session);
      if (chatStore.activeSessionId === session.id) await chatStore.refreshActive();
    }
    showRename.value = false;
  } catch (error) {
    ElMessage.error(`重命名失败：${errorText(error)}`);
  } finally {
    renaming.value = false;
  }
}

async function confirmDelete() {
  const target = deleteTarget.value;
  if (target === null) return;
  deleting.value = true;
  try {
    if (target.kind === "workspace") {
      const sessionIds = sessionsStore
        .ofWorkspace(target.workspace.id)
        .map((session) => session.id);
      if (sessionIds.includes(chatStore.activeSessionId)) chatStore.closeActive();
      await workspaceStore.remove(target.workspace.id);
      await sessionsStore.refresh();
      ElMessage.success(`工作空间「${target.workspace.name}」及其全部会话已删除`);
    } else {
      if (chatStore.activeSessionId === target.session.id) chatStore.closeActive();
      await sessionApi.remove(target.session.id);
      sessionsStore.removeLocal(target.session.id);
      ElMessage.success(`会话「${sessionLabel(target.session)}」已删除`);
    }
    showDelete.value = false;
  } catch (error) {
    ElMessage.error(`删除失败：${errorText(error)}`);
  } finally {
    deleting.value = false;
  }
}

function onDocPointerDown(event: Event) {
  const menuEl = document.querySelector(".context-menu");
  if (menuEl && event.target instanceof Node && menuEl.contains(event.target)) return;
  closeCtx();
}

onMounted(() => {
  document.addEventListener("pointerdown", onDocPointerDown);
  document.addEventListener("contextmenu", onDocPointerDown);
  window.addEventListener("blur", onDocPointerDown);
  window.addEventListener("resize", onDocPointerDown);
  document.addEventListener("scroll", onDocPointerDown, true);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointerDown);
  document.removeEventListener("contextmenu", onDocPointerDown);
  window.removeEventListener("blur", onDocPointerDown);
  window.removeEventListener("resize", onDocPointerDown);
  document.removeEventListener("scroll", onDocPointerDown, true);
});
</script>

<style lang="scss" scoped>
.sidebar {
  display: flex;
  flex-direction: column;
  background-color: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  user-select: none;
  overflow: hidden;
}

.search-box {
  padding: 10px 12px 4px;
}

.attention-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 6px 12px 0;
  padding: 6px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  font-size: 12px;
  cursor: pointer;

  &:hover {
    background: var(--el-fill-color-light);
  }
}

.attention-label {
  flex: 1;
}

.attention-badge {
  min-width: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--el-color-danger);
  color: #fff;
  text-align: center;
  font-size: 11px;
  line-height: 18px;
}

.attention-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}

.attention-item {
  padding: 8px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  margin-bottom: 8px;
  cursor: pointer;

  &:hover {
    background: var(--el-fill-color-light);
  }

  &.is-silent {
    opacity: 0.75;
  }
}

.attention-item-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.attention-session {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.attention-dismiss {
  margin-left: auto;
}

.attention-detail {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  word-break: break-word;
}

.section {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
}

.search-group {
  margin-bottom: 8px;
}

.search-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 1px 8px;
  padding: 6px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;

  &:hover {
    background-color: var(--el-fill-color-light);
  }
}

.message-hit {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}

.search-snippet {
  width: 100%;
  color: var(--el-text-color-regular);
  line-height: 1.5;
  word-break: break-word;
}

.search-session {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.section-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  letter-spacing: 1px;
}

.workspace-block {
  margin-bottom: 4px;
}

.workspace-row,
.session-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  margin: 1px 8px;
  padding: 0 10px;
  border-radius: 4px;
  cursor: pointer;

  &:hover {
    background-color: var(--el-fill-color-light);
  }

  &.is-active {
    background-color: var(--tree-current-bg);
    color: var(--tree-current-text);
    font-weight: 600;
  }
}

.session-row {
  padding-left: 30px;
  height: 32px;
}

.row-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}

.row-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.running-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--el-color-primary);
  animation: blink 1.2s infinite;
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

.tree-empty {
  padding: 24px 16px;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-placeholder);
}

.sidebar-footer {
  padding: 12px;
  border-top: 1px solid var(--el-border-color);
}

.new-chat-btn {
  width: 100%;
}

.settings-btn {
  width: 100%;
  margin-top: 8px;
  color: var(--el-text-color-secondary);
}

.delete-warning {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
}

.context-menu {
  position: fixed;
  z-index: 3000;
  min-width: 150px;
  padding: 4px;
  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
  box-shadow: var(--el-box-shadow-light);

  .context-menu-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 12px;
    font-size: 13px;
    color: var(--el-text-color-regular);
    border-radius: 4px;
    cursor: pointer;

    &:hover {
      background: rgba(var(--el-color-primary-rgb), 0.12);
      color: var(--el-color-primary);
    }

    &.danger {
      color: var(--el-color-danger);
    }
  }
}
</style>
