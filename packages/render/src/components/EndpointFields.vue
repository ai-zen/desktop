<template>
  <div class="endpoint-fields">
    <el-input
      :model-value="modelValue.name"
      size="small"
      placeholder="名称"
      @update:model-value="update('name', $event)"
    />
    <el-input
      :model-value="modelValue.base_url"
      size="small"
      placeholder="base_url"
      @update:model-value="update('base_url', $event)"
    />
    <el-input
      :model-value="modelValue.api_key"
      size="small"
      type="password"
      show-password
      placeholder="api_key"
      @update:model-value="update('api_key', $event)"
    />
  </div>
</template>

<script setup lang="ts">
interface EndpointFieldsValue {
  name: string;
  base_url: string;
  api_key: string;
}

const props = defineProps<{ modelValue: EndpointFieldsValue }>();
const emit = defineEmits<{ "update:modelValue": [value: EndpointFieldsValue] }>();

function update(key: keyof EndpointFieldsValue, value: string) {
  emit("update:modelValue", { ...props.modelValue, [key]: value });
}
</script>

<style lang="scss" scoped>
.endpoint-fields {
  display: grid;
  grid-template-columns: 1fr 1.4fr 1.4fr;
  gap: 8px;
  align-items: center;
  flex: 1;
  min-width: 0;
}
</style>
