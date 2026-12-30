<template>
  <div class="app-wrapper">
    <TitleBar />

    <!-- Settings stays reachable while disconnected: it is the recovery path back to local / another host. -->
    <SettingsView v-if="uiStore.currentView === 'settings'" />
    <SetupView v-else-if="connectionStore.isUnset" />
    <StatusView v-else-if="!connectionStore.isReady" />
    <GuideView v-else-if="uiStore.currentView === 'guide'" />
    <MainView v-else />
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, watch } from "vue";
import { ElMessage } from "element-plus";
import TitleBar from "./components/TitleBar.vue";
import GuideView from "./views/guide/index.vue";
import MainView from "./views/main/index.vue";
import SettingsView from "./views/settings/index.vue";
import SetupView from "./views/setup/index.vue";
import StatusView from "./views/status/index.vue";
import { errorText } from "./apis/host.js";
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

let unsubscribeState: (() => void) | null = null;
let disposed = false;
let initialized = false;

async function init(): Promise<void> {
  await uiStore.loadOptions();
  await workspaceStore.load();
  await sessionsStore.startWatching();

  if (uiStore.currentView !== "settings") {
    uiStore.setView(workspaceStore.workspaces.length === 0 ? "guide" : "main");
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
});

watch(
  () => connectionStore.isReady,
  (ready) => {
    if (!ready) {
      initialized = false;
      sessionsStore.stopWatching();
      chatStore.reset();
      return;
    }
    void initOnce();
  },
);

onUnmounted(() => {
  disposed = true;
  unsubscribeState?.();
  unsubscribeState = null;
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
);
      chatStore.reset();
      return;
    }
    void initOnce();
  },
);

onUnmounted(() => {
  disposed = true;
  unsubscribeState?.();
  unsubscribeState = null;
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
