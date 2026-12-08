<script setup lang="ts">
import { onUnmounted, ref } from 'vue';

const props = defineProps<{
  modelValue: string;
  disabled: boolean;
  sending?: boolean;
  request: () => Promise<boolean>;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const remaining = ref(0);
let timer: ReturnType<typeof setInterval> | undefined;
let active = true;

function updateCode(event: Event) {
  const value = (event as CustomEvent<{ value: string }>).detail?.value ?? (event.target as HTMLInputElement | null)?.value ?? '';
  emit('update:modelValue', value);
}

async function send() {
  if (props.disabled || remaining.value || !await props.request() || !active) return;
  const until = Date.now() + 60_000;
  remaining.value = 60;
  timer = setInterval(() => {
    remaining.value = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    if (!remaining.value) clearInterval(timer);
  }, 1000);
}

onUnmounted(() => {
  active = false;
  clearInterval(timer);
});
</script>

<template>
  <view class="code-field">
    <text>邮箱验证码</text>
    <view class="code-row">
      <input :value="modelValue" type="number" class="code-input" maxlength="6" aria-label="邮箱验证码"
        placeholder="6 位验证码" @input="updateCode" />
      <button class="code-send" :disabled="disabled || remaining > 0" @tap="send">
        {{ sending ? '发送中…' : remaining ? remaining + ' 秒后重发' : '发送验证码' }}
      </button>
    </view>
  </view>
</template>

<style scoped>
.code-field { display: grid; gap: 6px; color: var(--ww-ink); font-size: 12px; }
.code-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.code-input, .code-send { min-width: 0; box-sizing: border-box; height: 44px; border: 1px solid var(--ww-input-line); border-radius: var(--ww-radius-sm); font-size: 14px; }
.code-input { width: 100%; padding: 0 11px; background: var(--ww-field); color: var(--ww-ink); }
.code-send { margin: 0; padding: 0 10px; line-height: 42px; background: var(--ww-surface); color: var(--ww-accent); white-space: nowrap; }
.code-send::after { border: 0; }
.code-send[disabled] { opacity: .62; }
</style>
