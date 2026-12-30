<template>
  <el-container class="main-view">
    <Sidebar />
    <el-container class="main-area">
      <ChatPanel />
    </el-container>
    <CommandPalette />
  </el-container>
</template>

<script setup lang="ts">
import Sidebar from "./Sidebar.vue";
import ChatPanel from "./ChatPanel.vue";
import CommandPalette from "./CommandPalette.vue";
</script>

<style lang="scss" scoped>
.main-view {
  flex: 1;
  overflow: hidden;
  padding: 0 8px 8px 8px;
  gap: 8px;
}

.main-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 8px;
}
</style>
