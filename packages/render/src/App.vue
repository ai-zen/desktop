<template>
  <div class="app-wrapper">
    <TitleBar />

    <!-- Settings stays reachable while disconnected: it is the recovery path back to local / another host. -->
    <SettingsView v-if="uiStore.currentView === 'settings'" />
    <SetupView v-else-if="connectionStore.isUnset" />
    <StatusView v-else-if="!connectionStore.isReady" />
    <OnboardingView v-else-if="!uiStore.hasApiKey" />
    <GuideView v-else-if="uiStore.currentView === 'guide'" />
    <MainView v-else />
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, watch } from "vue";
import { ElMessage } from "element-plus";
import { ATTENTION_OPEN_CHANNEL } from "@ai-zen/desktop-shared";
import TitleBar from "./components/TitleBar.vue";
import GuideView from "./views/guide/index.vue";
import MainView from "./views/main/index.vue";
import OnboardingView from "./views/onboarding/index.vue";
import SettingsView from "./views/settings/index.vue";
import SetupView from "./views/setup/index.vue";
import StatusView from "./views/status/index.vue";
import { errorText } from "./apis/host.js";
import { sessionLabel } from "./lib/status.js";
import { useAttentionStore } from "./stores/attention.js";
import { useUiStore } from "./stores/ui.js";
import { useWorkspaceStore } from "./stores/workspace.js";
import { useSessionsStore } from "./stores/sessions.js";
import { useChatStore } from "./stores/chat.js";
import { useConnectionStore } from "./stores/connection.js";

const uiStore = useUiStore();
const workspaceStore = useWorkspaceStore();
const sessionsStore = useSessionsStore();
const chatStore = useChatStore();
const connectionStore = useConnectionStore();
const attentionStore = useAttentionStore();

let unsubscribeState: (() => void) | null = null;
let stopAttentionListener: (() => void) | null = null;
let disposed = false;
let initialized = false;

async function init(): Promise<void> {
  await uiStore.loadOptions();
  await workspaceStore.load();
  await sessionsStore.startWatching();
  attentionStore.start();

  if (uiStore.currentView !== "settings") {
    uiStore.setView(workspaceStore.workspaces.length === 0 ? "guide" : "main");
  }
}

async function openAttentionSession(sessionId: string): Promise<void> {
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

async function initOnce(): Promise<void> {
  if (initialized) return;
  initialized = true;
  try {
    await init();
  } catch (error) {
    console.error(`[app] 初始化失败：${errorText(error)}`);
    ElMessage.error(`初始化失败：${errorText(error)}`);
  }
}

onMounted(async () => {
  try {
    const stop = await connectionStore.startWatching();
    if (disposed) {
      stop();
      return;
    }
    unsubscribeState = stop;
  } catch (error) {
    console.error(`[app] 查询连接状态失败：${errorText(error)}`);
  }
  const onAttentionOpen = (payload: unknown): void => {
    const sessionId = (payload as { session_id?: unknown } | null)?.session_id;
    if (typeof sessionId === "string" && sessionId !== "") {
      void openAttentionSession(sessionId);
    }
  };
  window.electronAPI.on(ATTENTION_OPEN_CHANNEL, onAttentionOpen);
  stopAttentionListener = () => window.electronAPI.off(ATTENTION_OPEN_CHANNEL, onAttentionOpen);
});

watch(
  () => connectionStore.isReady,
  (ready) => {
    if (!ready) {
      initialized = false;
      attentionStore.stop();
      sessionsStore.stopWatching();
      chatStore.reset();
      return;
    }
    void initOnce();
  },
);

watch(
  () => chatStore.activeSessionId,
  (sessionId) => {
    const session = sessionId === "" ? null : sessionsStore.byId[sessionId] ?? chatStore.view;
    window.electronAPI.app.mini.setActiveSession(
      sessionId,
      session === null ? "" : sessionLabel(session),
    );
    if (connectionStore.isReady) void attentionStore.refresh();
  },
);

onUnmounted(() => {
  disposed = true;
  unsubscribeState?.();
  unsubscribeState = null;
  stopAttentionListener?.();
  stopAttentionListener = null;
  attentionStore.stop();
  sessionsStore.stopWatching();
  chatStore.reset();
});
</script>

<style lang="scss">
.app-wrapper {
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
