<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { deliveryKey, deliveryNotice, remainingSeconds, startCooldown } from '../../../public/js/components/codeDelivery.js';

const props = defineProps<{
  modelValue: string;
  disabled: boolean;
  purpose: string;
  email: string;
  account?: string;
  sending?: boolean;
  request: () => Promise<boolean>;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: string] }>();
const remaining = ref(0);
const key = computed(() => deliveryKey(props.purpose, props.email, props.account));
const notice = ref('');
const pending = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let active = true;

function refresh() {
  clearTimeout(timer);
  remaining.value = remainingSeconds(key.value);
  if (remaining.value) {
    notice.value = deliveryNotice(props.purpose, props.email);
    timer = setTimeout(refresh, 1000);
  }
}

watch(key, (_value, previous) => {
  if (previous !== undefined) emit('update:modelValue', '');
  notice.value = '';
  refresh();
}, { immediate: true });

function updateCode(event: Event) {
  const value = (event as CustomEvent<{ value: string }>).detail?.value ?? (event.target as HTMLInputElement | null)?.value ?? '';
  emit('update:modelValue', value);
}

async function send() {
  if (props.disabled || pending.value || remainingSeconds(key.value)) return;
  const target = key.value;
  pending.value = true;
  try {
    if (await props.request()) {
      startCooldown(target);
      if (active && target === key.value) emit('update:modelValue', '');
    }
  } finally {
    pending.value = false;
    if (active) refresh();
  }
}

onUnmounted(() => {
  active = false;
  clearTimeout(timer);
});
</script>

<template>
  <view class="code-field">
    <text>邮箱验证码</text>
    <view class="code-row">
      <input :value="modelValue" type="number" class="code-input" maxlength="6" aria-label="邮箱验证码"
        placeholder="6 位验证码" @input="updateCode" />
      <button class="code-send" :disabled="disabled || pending || remaining > 0" @tap="send">
        {{ sending || pending ? '发送中…' : remaining ? remaining + ' 秒后重发' : '发送验证码' }}
      </button>
    </view>
    <text v-if="notice" class="delivery-notice" aria-live="polite">{{ notice }}</text>
  </view>
</template>

<style scoped>
.code-field { display: grid; gap: 6px; color: var(--ww-ink); font-size: 12px; }
.delivery-notice { color: var(--ww-muted); line-height: 1.5; overflow-wrap: anywhere; }
.code-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.code-input, .code-send { min-width: 0; box-sizing: border-box; height: 44px; border: 1px solid var(--ww-input-line); border-radius: var(--ww-radius-sm); font-size: 14px; }
.code-input { width: 100%; padding: 0 11px; background: var(--ww-field); color: var(--ww-ink); }
.code-send { margin: 0; padding: 0 10px; line-height: 42px; background: var(--ww-surface); color: var(--ww-accent); white-space: nowrap; }
.code-send::after { border: 0; }
.code-send[disabled] { opacity: .62; }
</style>
