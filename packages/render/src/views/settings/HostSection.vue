<template>
  <div class="host-section">
    <div class="host-card">
      <div class="row">
        <span class="label">当前连接</span>
        <span class="value">{{ connectionLabel }}</span>
      </div>
      <div class="row">
        <span class="label">宿主版本</span>
        <span class="value mono">{{ currentVersion || "未知" }}</span>
      </div>
      <div class="row">
        <span class="label">协议版本</span>
        <span class="value">{{ protocolVersion || "-" }}</span>
      </div>
    </div>

    <div class="section-actions">
      <el-button size="small" :loading="checking" @click="checkLatest">检查最新版本</el-button>
    </div>

    <el-alert
      v-if="checkError"
      type="error"
      :title="checkError"
      :closable="false"
      show-icon
      class="notice"
    />
    <el-alert
      v-else-if="latestVersion !== ''"
      :type="hasNewer ? 'warning' : 'success'"
      :title="latestTitle"
      :closable="false"
      show-icon
      class="notice"
    />

    <el-form label-width="96px" @submit.prevent>
      <el-form-item label="目标版本">
        <el-input
          v-model="targetVersion"
          size="small"
          placeholder="具体版本号，例如 2.0.0-alpha.24"
          class="version-input"
        />
        <el-button
          size="small"
          type="primary"
          :loading="upgrading"
          :disabled="targetVersion.trim() === ''"
          @click="upgrade"
        >
          升级
        </el-button>
      </el-form-item>
    </el-form>

    <p class="hint">
      宿主升级只接受明确的版本号：宿主写入版本 pin 后退出，再由拉起方启动目标版本。本地宿主由桌面端重新拉起（需要本机可用
      npx）；远程宿主由那台机器重新拉起，桌面端会自动重连。
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";

import { errorText } from "../../apis/host.js";
import { upgradesApi } from "../../apis/index.js";
import { compareVersions, parseVersion, pickNewest } from "../../lib/version.js";
import { useConnectionStore } from "../../stores/connection.js";

const HOST_PACKAGE = "@ai-zen/agents-host";

const connectionStore = useConnectionStore();

const checking = ref(false);
const checkError = ref("");
const latestVersion = ref("");
const targetVersion = ref("");
const upgrading = ref(false);

const currentVersion = computed(() =>
  connectionStore.state?.status === "ready" ? connectionStore.state.version : "",
);
const protocolVersion = computed(() =>
  connectionStore.state?.status === "ready" ? connectionStore.state.protocol : 0,
);
const connectionLabel = computed(() =>
  connectionStore.state && "label" in connectionStore.state
    ? connectionStore.state.label
    : "未知",
);
const hasNewer = computed(() => {
  if (latestVersion.value === "" || currentVersion.value === "") return false;
  const order = compareVersions(latestVersion.value, currentVersion.value);
  return order !== null && order > 0;
});
const latestTitle = computed(() =>
  hasNewer.value
    ? `发现新版本 ${latestVersion.value}（当前 ${currentVersion.value}）`
    : latestVersion.value === currentVersion.value
      ? `已是最新版本 ${latestVersion.value}`
      : `最新版本为 ${latestVersion.value}（当前 ${currentVersion.value}）`,
);

async function checkLatest() {
  checking.value = true;
  checkError.value = "";
  try {
    const response = await fetch(`https://registry.npmjs.org/${HOST_PACKAGE}/dist-tags`, {
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`registry 返回 HTTP ${response.status}`);
    const parsed: unknown = await response.json();
    if (typeof parsed !== "object" || parsed === null) throw new Error("registry 返回的不是 JSON 对象");
    const versions = Object.values(parsed as Record<string, unknown>).filter(
      (value): value is string => typeof value === "string",
    );
    const newest = pickNewest(versions);
    if (newest === undefined) throw new Error("发布标签中没有可解析的版本号");
    latestVersion.value = newest;
    if (targetVersion.value.trim() === "") targetVersion.value = newest;
  } catch (error) {
    latestVersion.value = "";
    checkError.value = `无法获取发布版本：${errorText(error)}`;
  } finally {
    checking.value = false;
  }
}

async function upgrade() {
  const version = targetVersion.value.trim();
  if (parseVersion(version) === null) {
    ElMessage.warning("请填写具体的版本号，例如 2.0.0-alpha.24");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将请求宿主切换到版本「${version}」：宿主会退出并重启，连接会短暂中断，进行中的回答可能中断。确定升级？`,
      "升级宿主",
      { type: "warning", confirmButtonText: "升级", cancelButtonText: "取消" },
    );
  } catch {
    return;
  }
  upgrading.value = true;
  try {
    const accepted = await upgradesApi.upgrade(version);
    ElMessage.success(`宿主已接受升级到 ${accepted.version}，正在重启并等待重新连上`);
  } catch (error) {
    ElMessage.error(`升级失败：${errorText(error)}`);
  } finally {
    upgrading.value = false;
  }
}
</script>

<style lang="scss" scoped>
.host-card {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 10px 12px;
  margin-bottom: 12px;
}

.row {
  display: flex;
  gap: 12px;
  padding: 4px 0;
  font-size: 13px;
}

.label {
  width: 96px;
  color: var(--el-text-color-secondary);
  flex-shrink: 0;
}

.value {
  min-width: 0;
  word-break: break-all;
}

.mono {
  font-family: monospace;
}

.section-actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.notice {
  margin-bottom: 12px;
}

.version-input {
  width: 280px;
  margin-right: 8px;
}

.hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
</style>
