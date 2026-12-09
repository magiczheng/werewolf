<script setup lang="ts">
import { guidePath } from '../guide';
import MiniProgramVersion from './MiniProgramVersion.vue';

defineProps<{ invite: string }>();
defineEmits<{ login: []; room: [mode: 'create' | 'join']; policy: [kind: 'privacy' | 'terms'] }>();

</script>

<template>
  <view class="guest">
    <view class="guest-hero">
      <image class="guest-art" src="/static/club-night.jpg" mode="aspectFill" />
      <view class="guest-shade" />
      <view class="hero-copy"><text class="guest-title">月夜俱乐部</text><text class="subtle">线下狼人杀 · 语音主持与投票</text></view>
    </view>
    <view class="stack">
      <view class="panel intro">
        <view><text class="title">先试玩一轮</text><text class="subtle detail">选一位玩家投票，立即查看本轮票型。无需登录。</text></view>
        <navigator class="primary guide-link" :url="guidePath('demo')">试玩投票</navigator>
      </view>
      <view class="row">
        <navigator class="secondary guide-link" :url="guidePath('roles')">角色图鉴</navigator>
        <navigator class="secondary guide-link" :url="guidePath('rules')">玩法说明</navigator>
      </view>
      <view class="panel access">
        <text class="title">{{ invite ? '好友邀请' : '和好友一起玩' }}</text>
        <text v-if="invite" class="subtle">好友房间 {{ invite }}</text>
        <view class="row">
          <button class="secondary" @tap="$emit('room', 'create')">创建房间</button>
          <button class="secondary" @tap="$emit('room', 'join')">加入房间</button>
        </view>
        <button class="secondary" @tap="$emit('login')">登录账号</button>
      </view>
      <view class="guest-footer">
        <view class="row">
          <button class="legal-link" @tap="$emit('policy', 'terms')">用户服务协议</button>
          <button class="legal-link" @tap="$emit('policy', 'privacy')">隐私政策</button>
        </view>
        <MiniProgramVersion />
      </view>
    </view>
  </view>
</template>

<style scoped>
.guest, .stack, .intro, .access { display: flex; flex-direction: column; gap: var(--ww-space-3); }
.guest-hero {
  position: relative;
  min-height: 148px;
  overflow: hidden;
  border: 1px solid var(--ww-line);
  border-radius: var(--ww-radius-lg);
  background: var(--ww-raised);
}
.guest-art, .guest-shade { position: absolute; inset: 0; width: 100%; height: 100%; }
.guest-shade { background: linear-gradient(90deg, #0d1916ed, #101e1880 64%, #101e1829); }
.hero-copy { position: absolute; left: var(--ww-space-4); bottom: var(--ww-space-4); display: flex; flex-direction: column; gap: 4px; }
.guest-title { font-size: 29px; font-weight: 750; color: var(--ww-ink); line-height: 1.2; }
.panel { padding: var(--ww-space-4); border: 1px solid var(--ww-divider); border-radius: var(--ww-radius); background: var(--ww-surface); box-shadow: var(--ww-shadow); }
.title { color: var(--ww-ink); font-size: 16px; font-weight: 700; }
.subtle { color: var(--ww-muted); font-size: 13px; line-height: 1.55; }
.detail { display: block; margin-top: 3px; }
.row { display: flex; align-items: center; gap: var(--ww-space-2); }
button, .guide-link { min-height: 44px; line-height: 42px; border: 1px solid transparent; margin: 0; font-size: 14px; font-weight: 650; border-radius: var(--ww-radius-sm); }
.guide-link { box-sizing: border-box; text-align: center; }
.row button, .row .guide-link { flex: 1; min-width: 0; }
.primary { color: var(--ww-on-accent); background: var(--ww-accent); }
.primary:active { background: var(--ww-accent-hover); }
.secondary { color: var(--ww-ink); background: var(--ww-raised); border-color: var(--ww-line); }
.secondary:active { background: var(--ww-hover); }
.legal-link { padding: 0 3px; font-size: 12px; color: var(--ww-muted); background: transparent; }
.guest-footer { text-align: center; }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) {
  .primary:hover { background: var(--ww-accent-hover); }
  .secondary:hover { background: var(--ww-hover); border-color: var(--ww-input-line); }
  .legal-link:hover { color: var(--ww-accent); }
}
/* #endif */
@media (max-height: 680px) {
  .guest-hero { min-height: 127px; }
  .panel { padding: var(--ww-space-3); }
}
</style>
