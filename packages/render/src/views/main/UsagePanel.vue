<template>
  <div class="usage-panel">
    <div class="usage-grid">
      <div class="usage-cell">
        <span class="label">累计 Token</span>
        <span class="value">{{ totals.total === null ? "-" : totals.total.toLocaleString() }}</span>
      </div>
      <div class="usage-cell">
        <span class="label">输入 / 输出</span>
        <span class="value">
          {{ totals.total === null ? "-" : `${totals.prompt.toLocaleString()} / ${totals.completion.toLocaleString()}` }}
        </span>
      </div>
      <div class="usage-cell">
        <span class="label">最近上下文</span>
        <span class="value">
          {{ status?.last_tokens ?? "-" }}
          <span v-if="status?.context_window"> / {{ status.context_window }}</span>
        </span>
      </div>
      <div class="usage-cell">
        <span class="label">速率</span>
        <span class="value">{{ rateText }}</span>
      </div>
      <div class="usage-cell">
        <span class="label">消息 / 助手回复</span>
        <span class="value">{{ messageCount }} / {{ assistantCount }}</span>
      </div>
      <div class="usage-cell">
        <span class="label">缓存读写</span>
        <span class="value">
          {{ totals.total === null ? "-" : `${totals.cached.toLocaleString()} / ${totals.cacheWrite.toLocaleString()}` }}
        </span>
      </div>
    </div>

    <div class="section-title">最近调用</div>
    <div v-if="recent.length === 0" class="hint">还没有带用量的回复</div>
    <div v-for="row in recent" :key="row.id" class="usage-row">
      <span class="row-time">{{ formatTime(row.created_at) }}</span>
      <span class="row-tokens">
        输入 {{ row.prompt }} · 输出 {{ row.completion }} · 合计 {{ row.total }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";

import { IDLE_RATE, sessionStatusOf } from "../../lib/status.js";
import { useChatStore } from "../../stores/chat.js";
import { useUiStore } from "../../stores/ui.js";

const chatStore = useChatStore();
const uiStore = useUiStore();

const definition = computed(() => uiStore.agentDocument(chatStore.view?.agent_id));

const status = computed(() => {
  if (chatStore.snapshot === null) return null;
  return sessionStatusOf({
    snapshot: chatStore.snapshot,
    streamOf: (id) => chatStore.streamOf(id),
    models: uiStore.textModels,
    agentDocument: definition.value,
    defaultModel: uiStore.defaultModel,
    rate: chatStore.rate ?? IDLE_RATE,
  });
});

const messageCount = computed(
  () => chatStore.messages.filter((message) => message.hidden !== true).length,
);
const assistantCount = computed(
  () =>
    chatStore.messages.filter(
      (message) => message.hidden !== true && message.role === "assistant",
    ).length,
);

const totals = computed(() => {
  let prompt = 0;
  let completion = 0;
  let total = 0;
  let cached = 0;
  let cacheWrite = 0;
  let has = false;
  for (const message of chatStore.messages) {
    const usage = message.usage;
    if (usage === undefined) continue;
    has = true;
    prompt += usage.prompt_tokens;
    completion += usage.completion_tokens;
    total += usage.total_tokens;
    cached += usage.cached_tokens ?? 0;
    cacheWrite += usage.cache_write_tokens ?? 0;
  }
  return { prompt, completion, total: has ? total : null, cached, cacheWrite };
});

const rateText = computed(() => {
  const rate = chatStore.rate ?? IDLE_RATE;
  const parts: string[] = [];
  if (rate.live !== null) parts.push(`实时 ${rate.live >= 100 ? Math.round(rate.live) : rate.live.toFixed(1)} tok/s`);
  if (rate.average !== null) {
    parts.push(`均速 ${rate.average >= 100 ? Math.round(rate.average) : rate.average.toFixed(1)} tok/s`);
  }
  return parts.length > 0 ? parts.join(" · ") : "-";
});

const recent = computed(() =>
  chatStore.messages
    .filter((message) => message.usage !== undefined)
    .slice(-12)
    .reverse()
    .map((message) => {
      const usage = message.usage!;
      return {
        id: message.id,
        created_at: message.created_at,
        prompt: usage.prompt_tokens,
        completion: usage.completion_tokens,
        total: usage.total_tokens,
      };
    }),
);

function formatTime(at: number): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "-";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
</script>

<style lang="scss" scoped>
.usage-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.usage-cell {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;

  .label {
    font-size: 11px;
    color: var(--el-text-color-secondary);
  }

  .value {
    font-size: 13px;
    font-weight: 600;
    word-break: break-word;
  }
}

.section-title {
  margin: 14px 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.usage-row {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
  border-bottom: 1px dashed var(--el-border-color-lighter);
  font-size: 12px;

  .row-time {
    color: var(--el-text-color-secondary);
    flex-shrink: 0;
  }

  .row-tokens {
    text-align: right;
  }
}
</style>
