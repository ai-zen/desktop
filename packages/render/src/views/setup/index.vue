<template>
  <div class="setup-view">
    <div class="setup-card">
      <div class="logo">
        <el-icon :size="56" color="var(--el-color-primary)"><Connection /></el-icon>
      </div>

      <h1 class="title">欢迎使用 AI-Zen</h1>
      <p class="desc">
        先选一个服务端。工作区、会话、助手、模型与设置都在 2.0 宿主那边；这个选择只做一次，之后自动连上次那台。
      </p>

      <el-form label-width="88px" class="setup-form" @submit.prevent>
        <el-form-item label="服务端">
          <el-radio-group v-model="mode" @change="onModeChange">
            <el-radio value="local">本机</el-radio>
            <el-radio value="remote">远程</el-radio>
          </el-radio-group>
        </el-form-item>

        <template v-if="mode === 'remote'">
          <el-form-item label="地址">
            <el-input
              v-model="url"
              placeholder="例如 127.0.0.1:8790 或 wss://example.com/ai-zen"
            />
          </el-form-item>
          <el-form-item label="凭证">
            <el-input
              v-model="token"
              type="password"
              show-password
              placeholder="留空则用本机 <数据根>/v2/run/token（仅回环地址）"
            />
          </el-form-item>
        </template>
      </el-form>

      <p class="hint">
        本地 = 读发现文件 <code>&lt;数据根&gt;/v2/run/host.json</code> 与本机令牌
        <code>run/token</code>；远程 = 只连上面填写的地址，不在本机拉起宿主。
      </p>

      <el-alert
        v-if="probeText"
        class="probe"
        :type="connectionStore.probe?.ok ? 'success' : 'error'"
        :title="probeText"
        :closable="false"
        show-icon
      />

      <div class="actions">
        <el-button
          v-if="mode === 'remote'"
          :loading="connectionStore.testing"
          @click="test"
        >
          测试连接
        </el-button>
        <el-button type="primary" :loading="connectionStore.saving" @click="save">
          保存并连接
        </el-button>
        <el-button text @click="goSettings">直接去设置</el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import { Connection } from "@element-plus/icons-vue";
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

function onModeChange() {
  if (mode.value === "local") connectionStore.resetProbe();
}

function candidate(): { url: string; token?: string } {
  const trimmedToken = token.value.trim();
  return trimmedToken === ""
    ? { url: url.value.trim() }
    : { url: url.value.trim(), token: trimmedToken };
}

async function test() {
  if (url.value.trim() === "") {
    ElMessage.warning("请先填写服务端地址");
    return;
  }
  try {
    await connectionStore.test(candidate());
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

async function save() {
  if (mode.value === "remote" && url.value.trim() === "") {
    ElMessage.warning("请先填写服务端地址");
    return;
  }
  const settings =
    mode.value === "local"
      ? ({ mode: "local" } as const)
      : { mode: "remote" as const, ...candidate() };
  try {
    await connectionStore.save(settings);
    ElMessage.success("已保存，正在连接");
  } catch (error) {
    ElMessage.error(errorText(error));
  }
}

function goSettings() {
  uiStore.setView("settings");
}
</script>

<style lang="scss" scoped>
.setup-view {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px 8px 8px;
}

.setup-card {
  width: 100%;
  max-width: 520px;
  padding: 44px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.06);
}

.logo {
  margin-bottom: 16px;
}

.title {
  font-size: 24px;
  font-weight: 700;
  margin: 0 0 12px 0;
  background: linear-gradient(135deg, var(--el-color-primary), #60a5fa);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.desc {
  font-size: 14px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
  margin: 0 0 20px 0;
  text-align: center;
}

.setup-form {
  width: 100%;
}

.hint {
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
  margin: 4px 0 16px 0;

  code {
    color: var(--el-text-color-regular);
  }
}

.probe {
  width: 100%;
  margin-bottom: 16px;
}

.actions {
  display: flex;
  gap: 8px;
}
</style>
