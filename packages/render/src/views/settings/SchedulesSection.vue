<template>
  <div class="schedules-section">
    <div class="section-actions">
      <el-button size="small" @click="load">刷新</el-button>
      <el-button size="small" type="primary" @click="openCreate">新增定时任务</el-button>
    </div>

    <el-alert
      v-if="unavailable"
      type="info"
      title="未连接宿主，定时任务读不到"
      :closable="false"
      show-icon
      class="notice"
    />

    <div v-if="!unavailable && schedules.length === 0" class="tree-empty">
      还没有定时任务
    </div>

    <div v-for="row in schedules" :key="row.id" class="card-row">
      <div class="row-head">
        <span class="message">{{ row.message }}</span>
        <el-switch
          :model-value="row.enabled"
          size="small"
          @change="toggleEnabled(row, Boolean($event))"
        />
      </div>
      <div class="row-meta">
        <el-tag size="small" type="info">{{ targetLabel(row.target) }}</el-tag>
        <span>{{ ruleLabel(row) }}</span>
        <span>下次：{{ formatTime(row.next_run_at) }}</span>
        <span v-if="row.last_run_at !== null">
          上次：{{ formatTime(row.last_run_at) }}
          <el-tag
            v-if="row.last_status !== null"
            size="small"
            :type="row.last_status === 'ok' ? 'success' : row.last_status === 'skipped' ? 'warning' : 'danger'"
          >
            {{ row.last_status }}
          </el-tag>
        </span>
      </div>
      <div v-if="row.last_error" class="row-error">{{ row.last_error }}</div>
      <div class="row-actions">
        <el-button size="small" @click="openEdit(row)">编辑</el-button>
        <el-button size="small" type="danger" plain @click="remove(row)">删除</el-button>
      </div>
    </div>

    <el-dialog v-model="dialog.open" :title="dialog.editingId === null ? '新增定时任务' : '编辑定时任务'" width="600px">
      <el-form label-width="90px" @submit.prevent>
        <el-form-item label="目标">
          <el-radio-group v-model="dialog.targetKind">
            <el-radio value="session">已有会话</el-radio>
            <el-radio value="new-session">新建会话</el-radio>
          </el-radio-group>
        </el-form-item>

        <template v-if="dialog.targetKind === 'session'">
          <el-form-item label="会话">
            <el-select v-model="dialog.sessionId" class="wide" filterable>
              <el-option
                v-for="session in sessionsStore.all"
                :key="session.id"
                :label="sessionLabel(session)"
                :value="session.id"
              />
            </el-select>
          </el-form-item>
        </template>
        <template v-else>
          <el-form-item label="工作空间">
            <el-select v-model="dialog.workspaceId" class="wide">
              <el-option
                v-for="workspace in workspaceStore.workspaces"
                :key="workspace.id"
                :label="workspace.name"
                :value="workspace.id"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="助手">
            <el-select v-model="dialog.agentId" class="wide">
              <el-option label="（默认助手）" value="" />
              <el-option
                v-for="agent in uiStore.agents"
                :key="agent.id"
                :label="agent.name"
                :value="agent.id"
              />
            </el-select>
          </el-form-item>
        </template>

        <el-form-item label="消息">
          <el-input v-model="dialog.message" type="textarea" :rows="3" placeholder="到点发送给会话的消息" />
        </el-form-item>

        <el-form-item label="规则">
          <el-radio-group v-model="dialog.ruleKind">
            <el-radio value="at">一次性</el-radio>
            <el-radio value="every">固定间隔</el-radio>
            <el-radio value="cron">cron</el-radio>
          </el-radio-group>
        </el-form-item>

        <template v-if="dialog.ruleKind === 'at'">
          <el-form-item label="时间">
            <input v-model="dialog.atLocal" type="datetime-local" class="native-input" />
          </el-form-item>
        </template>
        <template v-else-if="dialog.ruleKind === 'every'">
          <el-form-item label="间隔">
            <el-input-number v-model="dialog.everyValue" :min="1" :step="1" :precision="0" />
            <el-select v-model="dialog.everyUnit" class="unit-select">
              <el-option label="秒" value="second" />
              <el-option label="分钟" value="minute" />
              <el-option label="小时" value="hour" />
            </el-select>
          </el-form-item>
        </template>
        <template v-else>
          <el-form-item label="表达式">
            <el-input v-model="dialog.cronExpr" placeholder="分 时 日 月 周，例如 0 9 * * 1-5" />
          </el-form-item>
          <el-form-item label="时区">
            <el-input v-model="dialog.cronTz" :placeholder="`留空使用本机时区 ${defaultTimezone()}`" />
          </el-form-item>
        </template>

        <el-form-item label="错过">
          <el-select v-model="dialog.missed" class="wide">
            <el-option label="补跑一次（5 分钟宽限内）" value="once" />
            <el-option label="跳过" value="skip" />
          </el-select>
        </el-form-item>

        <el-form-item label="预览">
          <div class="preview" :class="{ 'is-error': previewError !== '' }">
            {{ previewError || previewText }}
          </div>
        </el-form-item>
      </el-form>
      <p v-if="dialog.error" class="dialog-error">{{ dialog.error }}</p>
      <template #footer>
        <el-button @click="dialog.open = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submit">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type {
  ScheduleMissed,
  ScheduleRow,
  ScheduleRuleInput,
  ScheduleTarget,
} from "@ai-zen/agents-sdk";

import { errorText } from "../../apis/host.js";
import { scheduleApi } from "../../apis/index.js";
import { defaultTimezone, nextCronTime } from "../../lib/cron.js";
import { sessionLabel } from "../../lib/status.js";
import { useSessionsStore } from "../../stores/sessions.js";
import { useUiStore } from "../../stores/ui.js";
import { useWorkspaceStore } from "../../stores/workspace.js";

type RuleKind = "at" | "every" | "cron";
type EveryUnit = "second" | "minute" | "hour";

const sessionsStore = useSessionsStore();
const workspaceStore = useWorkspaceStore();
const uiStore = useUiStore();

const schedules = ref<ScheduleRow[]>([]);
const unavailable = ref(false);
const saving = ref(false);

function blankDialog() {
  return {
    open: false,
    editingId: null as string | null,
    targetKind: "session" as "session" | "new-session",
    sessionId: "",
    workspaceId: "",
    agentId: "",
    message: "",
    ruleKind: "every" as RuleKind,
    atLocal: "",
    everyValue: 60,
    everyUnit: "minute" as EveryUnit,
    cronExpr: "0 9 * * *",
    cronTz: "",
    missed: "once" as ScheduleMissed,
    error: "",
  };
}

const dialog = reactive(blankDialog());

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatTime(at: number | null): string {
  if (at === null) return "-";
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "-";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function targetLabel(target: ScheduleTarget): string {
  if (target.kind === "session") {
    const session = sessionsStore.byId[target.session_id];
    return `会话：${session === undefined ? target.session_id : sessionLabel(session)}`;
  }
  const workspace = workspaceStore.workspaces.find((row) => row.id === target.workspace_id);
  const agent = target.agent_id === null ? "默认助手" : target.agent_id;
  return `新会话：${workspace?.name ?? target.workspace_id} / ${agent}`;
}

function ruleLabel(row: ScheduleRow): string {
  const rule = row.rule;
  if (rule.kind === "at") return `一次性：${formatTime(rule.at)}`;
  if (rule.kind === "every") {
    if (rule.every % 3_600_000 === 0) return `每 ${rule.every / 3_600_000} 小时`;
    if (rule.every % 60_000 === 0) return `每 ${rule.every / 60_000} 分钟`;
    if (rule.every % 1000 === 0) return `每 ${rule.every / 1000} 秒`;
    return `每 ${rule.every} 毫秒`;
  }
  return `cron ${rule.expr}（${rule.tz}）`;
}

function everyMs(): number {
  const multiplier =
    dialog.everyUnit === "hour" ? 3_600_000 : dialog.everyUnit === "minute" ? 60_000 : 1000;
  return Math.round(dialog.everyValue * multiplier);
}

const previewError = computed(() => {
  try {
    if (dialog.ruleKind === "at") {
      if (dialog.atLocal === "") return "";
      const at = new Date(dialog.atLocal).getTime();
      if (!Number.isFinite(at)) throw new Error("请选择有效的日期时间");
      if (at <= Date.now()) throw new Error("时间必须位于未来");
      return "";
    }
    if (dialog.ruleKind === "every") {
      if (!Number.isFinite(dialog.everyValue) || dialog.everyValue <= 0) {
        throw new Error("间隔必须是正数");
      }
      if (!Number.isInteger(everyMs())) throw new Error("间隔换算后必须是整数毫秒");
      return "";
    }
    if (dialog.cronExpr.trim() === "") return "请填写 cron 表达式";
    const tz = dialog.cronTz.trim() === "" ? defaultTimezone() : dialog.cronTz.trim();
    if (nextCronTime(dialog.cronExpr, tz, Date.now()) === null) {
      throw new Error("cron 表达式没有未来触发时间");
    }
    return "";
  } catch (error) {
    return `规则有误：${errorText(error)}`;
  }
});

const previewText = computed(() => {
  if (previewError.value !== "") return "";
  if (dialog.ruleKind === "at") {
    if (dialog.atLocal === "") return "选择时间后显示预览";
    return `下次运行（预览）：${formatTime(new Date(dialog.atLocal).getTime())}`;
  }
  if (dialog.ruleKind === "every") {
    return `下次运行（预览）：${formatTime(Date.now() + everyMs())}`;
  }
  const tz = dialog.cronTz.trim() === "" ? defaultTimezone() : dialog.cronTz.trim();
  const next = nextCronTime(dialog.cronExpr, tz, Date.now());
  return `下次运行（预览）：${formatTime(next)}（${tz}）`;
});

async function load() {
  try {
    const result = await scheduleApi.list();
    schedules.value = result.schedules;
    unavailable.value = false;
  } catch {
    schedules.value = [];
    unavailable.value = true;
  }
}

function openCreate() {
  const fresh = blankDialog();
  fresh.open = true;
  fresh.sessionId = chatFallbackSessionId();
  fresh.workspaceId = workspaceStore.activeWorkspaceId;
  fresh.agentId = uiStore.defaultAgent ?? "";
  Object.assign(dialog, fresh);
}

function chatFallbackSessionId(): string {
  return sessionsStore.all[0]?.id ?? "";
}

function openEdit(row: ScheduleRow) {
  Object.assign(dialog, blankDialog());
  dialog.open = true;
  dialog.editingId = row.id;
  dialog.message = row.message;
  dialog.missed = row.missed;
  if (row.target.kind === "session") {
    dialog.targetKind = "session";
    dialog.sessionId = row.target.session_id;
  } else {
    dialog.targetKind = "new-session";
    dialog.workspaceId = row.target.workspace_id;
    dialog.agentId = row.target.agent_id ?? "";
  }
  if (row.rule.kind === "at") {
    dialog.ruleKind = "at";
    const date = new Date(row.rule.at);
    if (!Number.isNaN(date.getTime())) {
      dialog.atLocal = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }
  } else if (row.rule.kind === "every") {
    dialog.ruleKind = "every";
    if (row.rule.every % 3_600_000 === 0) {
      dialog.everyValue = row.rule.every / 3_600_000;
      dialog.everyUnit = "hour";
    } else if (row.rule.every % 60_000 === 0) {
      dialog.everyValue = row.rule.every / 60_000;
      dialog.everyUnit = "minute";
    } else {
      dialog.everyValue = Math.max(1, Math.round(row.rule.every / 1000));
      dialog.everyUnit = "second";
    }
  } else {
    dialog.ruleKind = "cron";
    dialog.cronExpr = row.rule.expr;
    dialog.cronTz = row.rule.tz;
  }
}

function buildTarget(): ScheduleTarget {
  if (dialog.targetKind === "session") {
    if (dialog.sessionId === "") throw new Error("请选择会话");
    return { kind: "session", session_id: dialog.sessionId };
  }
  if (dialog.workspaceId === "") throw new Error("请选择工作空间");
  return {
    kind: "new-session",
    workspace_id: dialog.workspaceId,
    agent_id: dialog.agentId === "" ? null : dialog.agentId,
  };
}

function buildRule(): ScheduleRuleInput {
  if (previewError.value !== "") throw new Error(previewError.value);
  if (dialog.ruleKind === "at") {
    return { kind: "at", at: new Date(dialog.atLocal).getTime() };
  }
  if (dialog.ruleKind === "every") {
    return { kind: "every", every: everyMs() };
  }
  const tz = dialog.cronTz.trim();
  return {
    kind: "cron",
    expr: dialog.cronExpr.trim(),
    ...(tz === "" ? {} : { tz }),
  };
}

async function submit() {
  dialog.error = "";
  let target: ScheduleTarget;
  let rule: ScheduleRuleInput;
  try {
    target = buildTarget();
    rule = buildRule();
    if (dialog.message.trim() === "") throw new Error("请填写消息正文");
  } catch (error) {
    dialog.error = errorText(error);
    return;
  }
  saving.value = true;
  try {
    if (dialog.editingId === null) {
      await scheduleApi.create({
        target,
        message: dialog.message,
        rule,
        missed: dialog.missed,
        enabled: true,
      });
      ElMessage.success("定时任务已创建");
    } else {
      await scheduleApi.update(dialog.editingId, {
        target,
        message: dialog.message,
        rule,
        missed: dialog.missed,
      });
      ElMessage.success("定时任务已保存");
    }
    dialog.open = false;
    await load();
  } catch (error) {
    dialog.error = errorText(error);
  } finally {
    saving.value = false;
  }
}

async function toggleEnabled(row: ScheduleRow, enabled: boolean) {
  try {
    await scheduleApi.update(row.id, { enabled });
    ElMessage.success(enabled ? "已启用" : "已停用");
    await load();
  } catch (error) {
    ElMessage.error(`切换失败：${errorText(error)}`);
  }
}

async function remove(row: ScheduleRow) {
  try {
    await ElMessageBox.confirm("确定删除该定时任务？", "删除定时任务", { type: "warning" });
  } catch {
    return;
  }
  try {
    await scheduleApi.remove(row.id);
    ElMessage.success("定时任务已删除");
    await load();
  } catch (error) {
    ElMessage.error(`删除失败：${errorText(error)}`);
  }
}

onMounted(() => {
  void load();
});
</script>

<style lang="scss" scoped>
.section-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-bottom: 8px;
}

.notice {
  margin-bottom: 12px;
}

.tree-empty {
  padding: 18px 0;
  text-align: center;
  font-size: 13px;
  color: var(--el-text-color-placeholder);
}

.card-row {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 10px 12px;
  margin-bottom: 8px;
}

.row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.message {
  font-size: 13px;
  font-weight: 600;
  white-space: pre-wrap;
  word-break: break-word;
}

.row-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.row-error {
  margin-top: 4px;
  font-size: 12px;
  color: var(--el-color-danger);
}

.row-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  margin-top: 8px;
}

.wide {
  width: 100%;
}

.native-input {
  width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  font-size: 13px;
  background: var(--el-fill-color-blank);
  color: var(--el-text-color-regular);
}

.unit-select {
  width: 100px;
  margin-left: 8px;
}

.preview {
  font-size: 12px;
  color: var(--el-text-color-secondary);

  &.is-error {
    color: var(--el-color-danger);
  }
}

.dialog-error {
  margin: 0;
  font-size: 12px;
  color: var(--el-color-danger);
}
</style>
