<script setup lang="ts">
defineProps<{ title: string; compact?: boolean; locked?: boolean }>();
defineEmits<{ close: [] }>();
</script>

<template>
  <view class="sheet-overlay">
    <view class="sheet-mask" @tap="!locked && $emit('close')" @touchmove.stop.prevent />
    <view class="sheet-panel" role="dialog" aria-modal="true" :aria-label="title">
      <view class="sheet-handle" aria-hidden="true" />
      <view class="sheet-header">
        <text class="sheet-title">{{ title }}</text>
        <button class="sheet-close" :disabled="locked" @tap="$emit('close')">关闭</button>
      </view>
      <view v-if="compact" class="sheet-compact"><slot /></view>
      <scroll-view v-else scroll-y class="sheet-content"><slot /></scroll-view>
    </view>
  </view>
</template>

<style scoped>
.sheet-overlay, .sheet-mask { position: fixed; inset: 0; }
.sheet-overlay { z-index: 70; display: flex; justify-content: center; align-items: flex-end; }
.sheet-mask { background: #050c0bde; }
.sheet-panel { animation: ww-sheet-enter 180ms ease-out both; position: relative; z-index: 1; box-sizing: border-box; width: 100%; max-width: 540px; padding: 13px 16px 14px; padding-bottom: calc(14px + env(safe-area-inset-bottom)); border: 1px solid var(--ww-line); border-radius: var(--ww-radius-lg) var(--ww-radius-lg) 0 0; background: var(--ww-surface); box-shadow: 0 -15px 45px #03090780; }
.sheet-handle { width: 34px; height: 3px; margin: -4px auto 9px; border-radius: 8px; background: #71877b; }
.sheet-header { display: flex; gap: 8px; justify-content: space-between; align-items: center; margin-bottom: 9px; border-bottom: 1px solid var(--ww-divider); padding-bottom: 6px; }
.sheet-title { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: 18px; font-weight: 700; color: var(--ww-ink); }
.sheet-close { margin: 0; border: 1px solid var(--ww-line); border-radius: 8px; padding: 0 13px; background: var(--ww-raised); color: var(--ww-ink); font-size: 13px; min-height: 42px; line-height: 40px; }
.sheet-content { height: 51vh; height: 51dvh; max-height: 445px; box-sizing: border-box; }
@media (max-height: 470px) {
  .sheet-content { height: 42vh; height: 42dvh; }
}
.sheet-compact { padding: 2px 0 0; }
.sheet-close:active { background: var(--ww-hover); }
.sheet-close[disabled] { background: var(--ww-raised); color: var(--ww-muted); }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) { .sheet-close:hover { background: var(--ww-hover); } }
@media (min-width: 720px) {
  .sheet-overlay { align-items: center; padding: var(--ww-space-4); }
  .sheet-panel { border-radius: var(--ww-radius-lg); }
}
/* #endif */
@media (prefers-reduced-motion: reduce) { .sheet-panel { animation: none; } }
</style>
