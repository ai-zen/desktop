<template>
  <div class="guide-view">
    <div class="guide-card">
      <div class="logo">
        <el-icon :size="56" color="var(--el-color-primary)"><MagicStick /></el-icon>
      </div>

      <h1 class="title">欢迎使用 AI-Zen</h1>
      <p class="desc">
        管理你的多个工作空间，每个工作空间对应一个本地目录，在各自目录下与助手协作对话。
      </p>

      <el-button type="primary" size="large" class="create-btn" @click="openForm">
        <el-icon style="margin-right: 6px"><Plus /></el-icon>
        创建第一个工作空间
      </el-button>
      <p class="hint">创建后可随时在侧栏添加更多工作空间</p>
    </div>

    <el-dialog
      v-model="showForm"
      title="创建工作空间"
      width="420px"
      :close-on-click-modal="false"
    >
      <el-form :model="form" label-width="64px" @submit.prevent>
        <el-form-item label="名称">
          <el-input v-model="form.name" placeholder="选填，默认使用文件夹名称" />
        </el-form-item>
        <el-form-item label="目录">
          <el-input v-model="form.cwd" placeholder="选填，默认使用桌面">
            <template #append>
              <el-button :icon="Folder" @click="chooseDirectory">选择</el-button>
            </template>
          </el-input>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showForm = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="handleCreate">创建</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref } from "vue";
import { ElMessage } from "element-plus";
import { Plus, MagicStick, Folder } from "@element-plus/icons-vue";
import { errorText } from "../../apis/host.js";
import { useWorkspaceStore } from "../../stores/workspace.js";
import { useUiStore } from "../../stores/ui.js";

const workspaceStore = useWorkspaceStore();
const uiStore = useUiStore();

const showForm = ref(false);
const creating = ref(false);
const form = reactive({ name: "", cwd: "" });

function openForm() {
  showForm.value = true;
}

async function chooseDirectory() {
  const dir = await window.electronAPI.selectDirectory();
  if (dir) form.cwd = dir;
}

async function handleCreate() {
  creating.value = true;
  try {
    await workspaceStore.create({ name: form.name, cwd: form.cwd });
    form.name = "";
    form.cwd = "";
    showForm.value = false;
    uiStore.setView("main");
  } catch (error) {
    ElMessage.error(`创建工作空间失败：${errorText(error)}`);
  } finally {
    creating.value = false;
  }
}
</script>

<style lang="scss" scoped>
.guide-view {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px 8px 8px;
}

.guide-card {
  width: 100%;
  max-width: 460px;
  padding: 48px 40px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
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
  line-height: 1.8;
  color: var(--el-text-color-secondary);
  margin: 0 0 28px 0;
}

.create-btn {
  width: 100%;
}

.hint {
  margin: 12px 0 0 0;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
