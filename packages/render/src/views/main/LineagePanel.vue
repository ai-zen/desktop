<template>
  <div class="lineage-panel">
    <div v-if="current === null" class="hint">选择一个会话后查看血缘关系</div>
    <template v-else>
      <div class="section-title">血缘树</div>
      <div v-if="tree.length === 0" class="hint">当前会话没有其他血缘关系</div>
      <div
        v-for="node in tree"
        :key="node.session.id"
        class="tree-row"
        :class="{ 'is-current': node.session.id === current.id }"
        :style="{ paddingLeft: `${node.depth * 14 + 8}px` }"
        @click="$emit('open', node.session.id)"
      >
        <span class="row-name">{{ sessionLabel(node.session) }}</span>
        <span v-if="node.session.id === current.id" class="mark">当前</span>
        <span v-if="node.session.alive && node.session.state !== 'idle'" class="running-dot" title="运行中" />
        <span v-if="node.session.handing_off" class="mark">交接中</span>
      </div>

      <template v-if="handoffChain.length > 0">
        <div class="section-title">交接链</div>
        <div
          v-for="item in handoffChain"
          :key="item.id"
          class="tree-row"
          @click="$emit('open', item.id)"
        >
          <span class="row-name">{{ item.name }}</span>
          <span class="mark">交接自</span>
        </div>
      </template>

      <div class="section-title">子会话（{{ children.length }}）</div>
      <div v-if="children.length === 0" class="hint">当前会话没有子会话</div>
      <ChildSessionCard
        v-for="child in children"
        :key="child.id"
        :session="child"
        @open="$emit('open', $event)"
      />
      <p class="footnote">
        子会话空闲且无人看管时会把最后答复自动回投到发起它的会话；回投结果以「来自 …」的消息出现在当前对话里。
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import type { SessionView } from "@ai-zen/agents-sdk";

import ChildSessionCard from "./ChildSessionCard.vue";
import { sessionLabel } from "../../lib/status.js";
import { useChatStore } from "../../stores/chat.js";
import { useSessionsStore } from "../../stores/sessions.js";

defineEmits<{ open: [sessionId: string] }>();

interface TreeNode {
  session: SessionView;
  depth: number;
}

const chatStore = useChatStore();
const sessionsStore = useSessionsStore();
const current = computed(() => chatStore.view);

const tree = computed<TreeNode[]>(() => {
  const currentSession = current.value;
  if (currentSession === null) return [];
  let rootId = currentSession.id;
  const seen = new Set<string>([rootId]);
  for (;;) {
    const row = sessionsStore.byId[rootId];
    const parentId = row?.lineage ?? null;
    if (parentId === null || seen.has(parentId)) break;
    seen.add(parentId);
    rootId = parentId;
  }
  const out: TreeNode[] = [];
  const visit = (id: string, depth: number, path: Set<string>): void => {
    const session = sessionsStore.byId[id];
    if (session === undefined || path.has(id)) return;
    out.push({ session, depth });
    const nextPath = new Set(path);
    nextPath.add(id);
    const children = sessionsStore.all
      .filter((row) => row.lineage === id)
      .sort((a, b) => a.created_at - b.created_at);
    for (const child of children) visit(child.id, depth + 1, nextPath);
  };
  visit(rootId, 0, new Set());
  return out;
});

const children = computed<SessionView[]>(() => {
  const currentSession = current.value;
  if (currentSession === null) return [];
  return sessionsStore.all
    .filter((row) => row.lineage === currentSession.id)
    .sort((a, b) => a.created_at - b.created_at);
});

const handoffChain = computed(() => {
  const currentSession = current.value;
  if (currentSession === null) return [];
  const out: { id: string; name: string }[] = [];
  const seen = new Set<string>([currentSession.id]);
  let next = currentSession.handoff_from ?? null;
  while (next !== null && !seen.has(next)) {
    seen.add(next);
    const row = sessionsStore.byId[next];
    out.push({ id: next, name: row === undefined ? next : sessionLabel(row) });
    next = row?.handoff_from ?? null;
  }
  return out;
});
</script>

<style lang="scss" scoped>
.lineage-panel {
  font-size: 12px;
}

.section-title {
  margin: 12px 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);

  &:first-child {
    margin-top: 0;
  }
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 4px;
  cursor: pointer;

  &:hover {
    background: var(--el-fill-color-light);
  }

  &.is-current {
    background: rgba(var(--el-color-primary-rgb), 0.1);
  }
}

.row-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mark {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.running-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--el-color-primary);
}

.hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  padding: 4px 0;
}

.footnote {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
</style>
