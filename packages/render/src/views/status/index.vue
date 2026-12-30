<template>
  <div class="status-view">
    <div class="status-card">
      <template v-if="status === null">
        <el-icon :size="32" class="spin loading-icon"><Loading /></el-icon>
        <p class="headline">正在读取连接配置…</p>
      </template>

      <template v-else-if="status === 'connecting'">
        <el-icon :size="40" class="spin loading-icon"><Loading /></el-icon>
        <p class="headline">正在连接 <strong>{{ label }}</strong></p>
        <p v-if="retryText" class="detail">{{ retryText }}</p>
        <div class="actions">
          <el-button @click="goSettings">去设置</el-button>
        </div>
      </template>

      <template v-else-if="status === 'error'">
        <p class="headline">连不上 <strong>{{ label }}</strong></p>
        <el-alert
          class="error-alert"
          type="error"
          :title="errorMessage"
          :closable="false"
          show-icon
        />
        <div class="actions">
          <el-button type="primary" :loading="connectionStore.reconnecting" @click="retry">
            重试
          </el-button>
          <el-button @click="goSettings">去设置</el-button>
        </div>
        <p class="detail">也可以在设置里改回本地，或换一个地址。</p>
      </template>

      <template v-else>
        <p class="headline">
          <template v-if="status === 'unset'">还没选服务端</template>
          <template v-else>已连接 <strong>{{ label }}</strong></template>
        </p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { Loading } from "@element-plus/icons-vue";
import { ElMessage } from "element-plus";
import { errorText } from "../../apis/host.js";
import { useUiStore } from "../../stores/ui.js";
import { useConnectionStore } from "../../stores/connection.js";

const uiStore = useUiStore();
const connectionStore = useConnectionStore();

const status = computed(() => connectionStore.state?.status ?? null);
const label = computed(() =>
  connectionStore.state && "label" in connectionStore.state ? connectionStore.state.label : "",
);
const errorMessage = computed(() =>
  connectionStore.state?.status === "error" ? connectionStore.state.message : "",
);
const retryText = computed(() => {
  const current = connectionStore.state;
  if (!current || current.status !== "connecting" || current.attempt <= 0) return "";
  const seconds = Math.ceil((current.nextRetryInMs ?? 0) / 1000);
  return `第 ${current.attempt} 次重试，约 ${seconds} 秒后`;
});

function goSettings() {
  uiStore.setView("settings");
}

async function retry() {
  try {
    await connectionStore.reconnect();
  } catch (error) {
    ElMessage.error(`重连失败：${errorText(error)}`);
  }
}
</script>

<style lang="scss" scoped>
.status-view {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px 8px 8px;
}

.status-card {
  width: 100%;
  max-width: 460px;
  padding: 44px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.06);
}

.loading-icon {
  margin-bottom: 16px;
  color: var(--el-color-primary);
}

.spin {
  animation: status-spin 1.2s linear infinite;
}

@keyframes status-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.headline {
  font-size: 16px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  margin: 0;

  strong {
    font-weight: 600;
    color: var(--el-text-color-primary);
    word-break: break-all;
  }
}

.detail {
  margin: 10px 0 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.error-alert {
  width: 100%;
  margin-top: 18px;
}

.actions {
  display: flex;
  gap: 8px;
  margin-top: 20px;
}
</style>
