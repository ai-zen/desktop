<template>
  <div class="connection-section">
    <el-form label-width="110px" @submit.prevent>
      <el-form-item label="连接方式">
        <el-radio-group v-model="mode" @change="onModeChange">
          <el-radio value="local">本地</el-radio>
          <el-radio value="remote">远程</el-radio>
        </el-radio-group>
      </el-form-item>

      <template v-if="mode === 'remote'">
        <el-form-item label="地址">
          <el-input v-model="url" class="wide" placeholder="wss://example.com/ai-zen" />
        </el-form-item>
        <el-form-item label="凭证">
          <el-input
            v-model="token"
            class="wide"
            type="password"
            show-password
            placeholder="留空则用本机 <数据根>/v2/run/token（仅回环地址）"
          />
        </el-form-item>
      </template>
    </el-form>

    <p class="connection-hint">
      本地 = 读发现文件 <code>&lt;数据根&gt;/v2/run/host.json</code> 与本机令牌
      <code>run/token</code>，必要时拉起随包分发的主机；远程 = 只连上面填写的地址，<strong>不会</strong>在本机拉起宿主。
      远程模式下看到的会话 / 工作区都属于那台机器。
    </p>

    <div class="connection-actions">
      <el-button :loading="connectionStore.testing" :disabled="mode !== 'remote'" @click="testConnection">
        测试连接
      </el-button>
      <el-button type="primary" :loading="connectionStore.saving" @click="saveConnection">
        保存并重连
      </el-button>
    </div>

    <el-alert
      v-if="probeText"
      class="connection-probe"
      :type="connectionStore.probe?.ok ? 'success' : 'error'"
      :title="probeText"
      :closable="false"
      show-icon
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { errorText } from "../../apis/host.js";
import { useConnectionStore } from "../../stores/connection.js";
import { useUiStore } from "../../stores/ui.js";

const connectionStore = useConnectionStore();
const uiStore = useUiStore();

const mode = ref<"local" | "remote">("local");
const url = ref("");
const token = ref("");

const probeText = computed(() => {
  const probe = connectionStore.probe;
  if (!probe) return "";
  return probe.ok
    ? `已连接：protocol ${probe.protocol} · ${probe.version} · ${probe.elapsedMs}ms`
    : probe.message;
});

async function loadConnection() {
  await connectionStore.load();
  mode.value = connectionStore.settings.mode;
  url.value = connectionStore.settings.url ?? "";
  token.value = connectionStore.settings.token ?? "";
}

function onModeChange() {
  if (mode.value === "local") connectionStore.resetProbe();
}

function remoteCandidate(): { url: string; token?: string } {
  const trimmedToken = token.value.trim();
  return trimmedToken === ""
    ? { url: url.value.trim() }
    : { url: url.value.trim(), token: trimmedToken };
}

async function testConnection() {
  if (url.value.trim() === "") {
    ElMessage.warning("请先填写服务端地址");
    return;
  }
  try {
    await connectionStore.test(remoteCandidate());
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

async function saveConnection() {
  if (mode.value === "remote" && url.value.trim() === "") {
    ElMessage.warning("请先填写服务端地址");
    return;
  }
  const next =
    mode.value === "local"
      ? ({ mode: "local" } as const)
      : { mode: "remote" as const, ...remoteCandidate() };
  if (next.mode === "remote") {
    try {
      await ElMessageBox.confirm(
        "保存后会立刻断开当前连接、连到这台宿主，进行中的回答会中断。确定保存？",
        "切换连接",
        { type: "warning", confirmButtonText: "保存并重连", cancelButtonText: "取消" },
      );
    } catch {
      return;
    }
  }
  try {
    await connectionStore.save(next);
    ElMessage.success("已保存，正在使用新的连接");
    try {
      await loadConnection();
    } catch (error) {
      ElMessage.error(`连接已保存，但重读配置失败：${errorText(error)}`);
    }
    uiStore.setView("main");
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

onMounted(async () => {
  try {
    await loadConnection();
  } catch (error) {
    ElMessage.error(`读取连接配置失败：${errorText(error)}`);
  }
});
</script>

<style lang="scss" scoped>
.wide {
  width: 100%;
}

.connection-hint {
  margin: 0 0 12px;
  padding-left: 110px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);

  code {
    color: var(--el-text-color-regular);
  }
}

.connection-actions {
  display: flex;
  gap: 8px;
  padding-left: 110px;
  margin-bottom: 12px;
}

.connection-probe {
  margin-bottom: 16px;
}
</style>
