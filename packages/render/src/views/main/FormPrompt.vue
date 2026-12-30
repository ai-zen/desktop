<template>
  <div class="form-prompt">
    <div class="form-head">
      <span class="form-message">{{ form.message }}</span>
      <span class="form-tag">{{ form.blocking ? "阻塞" : "非阻塞" }}</span>
    </div>

    <div v-for="entry in fields" :key="entry.name" class="form-field">
      <label class="field-label">
        {{ entry.label }}
        <span v-if="entry.required" class="required">*</span>
      </label>
      <div v-if="entry.field.description" class="field-desc">{{ entry.field.description }}</div>

      <el-select
        v-if="entry.field.type === 'string' && entry.options.length > 0"
        v-model="values[entry.name]"
        class="wide"
        size="small"
      >
        <el-option
          v-for="option in entry.options"
          :key="option.value"
          :label="option.label"
          :value="option.value"
        />
      </el-select>

      <el-input
        v-else-if="entry.field.type === 'string'"
        v-model="values[entry.name]"
        size="small"
        :maxlength="entry.field.maxLength"
        :placeholder="entry.field.default ?? ''"
      />

      <el-input-number
        v-else-if="entry.field.type === 'number' || entry.field.type === 'integer'"
        v-model="values[entry.name]"
        size="small"
        :min="entry.field.minimum"
        :max="entry.field.maximum"
        :step="entry.field.type === 'integer' ? 1 : 0.1"
        :precision="entry.field.type === 'integer' ? 0 : undefined"
      />

      <el-switch v-else-if="entry.field.type === 'boolean'" v-model="values[entry.name]" />

      <el-select
        v-else-if="entry.field.type === 'array'"
        v-model="values[entry.name]"
        multiple
        class="wide"
        size="small"
      >
        <el-option
          v-for="option in entry.options"
          :key="option.value"
          :label="option.label"
          :value="option.value"
        />
      </el-select>
    </div>

    <el-alert v-if="error" type="error" :title="error" :closable="false" show-icon class="form-error" />

    <div class="form-actions">
      <el-button
        v-for="action in buttons"
        :key="action"
        size="small"
        :type="action === 'accept' ? 'primary' : action === 'decline' ? 'danger' : 'default'"
        :plain="action !== 'accept'"
        :loading="submitting === true && action === 'accept'"
        @click="answer(action)"
      >
        {{ actionLabel(action) }}
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";

import type { FormAction, FormAnswer, FormField, FormRequest } from "@ai-zen/agents-sdk";

interface FieldEntry {
  name: string;
  field: FormField;
  label: string;
  required: boolean;
  options: { label: string; value: string }[];
}

const props = defineProps<{ form: FormRequest; submitting?: boolean }>();
const emit = defineEmits<{ answer: [answer: FormAnswer] }>();

const values = reactive<Record<string, string | number | boolean | string[]>>({});
const error = ref("");

const fields = computed<FieldEntry[]>(() => {
  const schema = props.form.requestedSchema;
  const requiredNames = schema.required ?? [];
  return Object.keys(schema.properties).map((name) => {
    const field = schema.properties[name]!;
    return {
      name,
      field,
      label: field.title ?? name,
      required: requiredNames.includes(name),
      options: optionsOf(field),
    };
  });
});

const buttons = computed<FormAction[]>(() => {
  const defined = props.form.buttons;
  if (defined === undefined) return ["accept", "decline", "cancel"];
  const ordered: FormAction[] = ["accept", "decline", "cancel"];
  return ordered.filter((action) => defined.includes(action));
});

function optionsOf(field: FormField): { label: string; value: string }[] {
  if (field.type === "string" && field.enum !== undefined) {
    return field.enum.map((value, index) => ({
      value,
      label: field.enumNames?.[index] ?? value,
    }));
  }
  if (field.type === "array") {
    return field.items.enum.map((value, index) => ({
      value,
      label: field.items.enumNames?.[index] ?? value,
    }));
  }
  return [];
}

function actionLabel(action: FormAction): string {
  if (action === "accept") return "提交";
  if (action === "decline") return "拒绝";
  return "取消";
}

function resetValues() {
  for (const entry of fields.value) {
    const field = entry.field;
    if (field.type === "boolean") values[entry.name] = field.default ?? false;
    else if (field.type === "array") values[entry.name] = [...(field.default ?? [])];
    else if (field.type === "number" || field.type === "integer") {
      values[entry.name] = field.default ?? 0;
    } else values[entry.name] = field.default ?? "";
  }
  error.value = "";
}

watch(() => props.form.id, resetValues, { immediate: true });

function answer(action: FormAction) {
  error.value = "";
  if (action !== "accept") {
    emit("answer", { action });
    return;
  }
  const problems = check();
  if (problems.length > 0) {
    error.value = problems.join("；");
    return;
  }
  const content: Record<string, unknown> = {};
  for (const entry of fields.value) {
    const field = entry.field;
    const value = values[entry.name];
    if (field.type === "number" || field.type === "integer") {
      if (value === "" || value === undefined) continue;
      content[entry.name] = Number(value);
    } else if (field.type === "array") {
      content[entry.name] = Array.isArray(value) ? [...value] : [];
    } else if (field.type === "boolean") {
      content[entry.name] = value === true;
    } else {
      if (field.type === "string" && field.enum !== undefined && String(value ?? "") === "") continue;
      content[entry.name] = String(value ?? "");
    }
  }
  emit("answer", { action: "accept", content });
}

function check(): string[] {
  const problems: string[] = [];
  for (const entry of fields.value) {
    const field = entry.field;
    const value = values[entry.name];
    const label = entry.label;
    if (field.type === "string") {
      const text = typeof value === "string" ? value : "";
      if (entry.required && text.length === 0) problems.push(`${label} 为必填项`);
      if (!entry.required && text.length === 0) continue;
      if (field.minLength !== undefined && text.length < field.minLength) {
        problems.push(`${label} 长度不足`);
      }
      if (field.maxLength !== undefined && text.length > field.maxLength) {
        problems.push(`${label} 超过长度上限`);
      }
      if (field.enum !== undefined && !field.enum.includes(text)) {
        problems.push(`${label} 不在可选范围内`);
      }
      if (text !== "" && formatProblem(field.format, text) !== undefined) {
        problems.push(`${label}：${formatProblem(field.format, text)}`);
      }
    } else if (field.type === "number" || field.type === "integer") {
      if (entry.required && (value === "" || value === undefined)) {
        problems.push(`${label} 为必填项`);
        continue;
      }
      if (value === "" || value === undefined) continue;
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) problems.push(`${label} 不是数字`);
      else if (field.type === "integer" && !Number.isInteger(parsed)) {
        problems.push(`${label} 不是整数`);
      } else if (field.minimum !== undefined && parsed < field.minimum) {
        problems.push(`${label} 小于下限`);
      } else if (field.maximum !== undefined && parsed > field.maximum) {
        problems.push(`${label} 大于上限`);
      }
    } else if (field.type === "array") {
      const picked = Array.isArray(value) ? value : [];
      if (entry.required && picked.length === 0) problems.push(`${label} 为必选项`);
      if (picked.some((item) => !field.items.enum.includes(item))) {
        problems.push(`${label} 含无效项`);
      }
      if (field.minItems !== undefined && picked.length < field.minItems) {
        problems.push(`${label} 项数不足`);
      }
      if (field.maxItems !== undefined && picked.length > field.maxItems) {
        problems.push(`${label} 项数超出上限`);
      }
    }
  }
  return problems;
}

function formatProblem(
  format: "email" | "uri" | "date" | "date-time" | undefined,
  text: string,
): string | undefined {
  switch (format) {
    case undefined:
      return undefined;
    case "email":
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? undefined : "请输入有效的邮箱地址";
    case "uri":
      return /^[a-z][a-z0-9+.-]*:\S*$/i.test(text) ? undefined : "请输入有效的链接";
    case "date":
      return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(text) ? undefined : "请输入 YYYY-MM-DD 日期";
    case "date-time":
      return /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}/.test(text)
        ? undefined
        : "请输入 ISO 8601 日期时间";
  }
}
</script>

<style lang="scss" scoped>
.form-prompt {
  margin: 0 20px 12px;
  padding: 12px 14px;
  border: 1px solid var(--el-color-warning);
  border-radius: 8px;
  background: var(--el-color-warning-light-9);
}

.form-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}

.form-message {
  font-size: 13px;
  font-weight: 600;
  white-space: pre-wrap;
}

.form-tag {
  font-size: 11px;
  color: var(--el-color-warning-dark-2);
}

.form-field {
  margin-bottom: 10px;
}

.field-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 4px;
}

.required {
  color: var(--el-color-danger);
}

.field-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}

.wide {
  width: 100%;
}

.form-error {
  margin-bottom: 8px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
