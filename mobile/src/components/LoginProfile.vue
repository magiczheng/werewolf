<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Session } from '../protocol';
import { avatarUrl } from '../server';
import { submittedNickname } from '../nickname';
import PlayerPortrait from './PlayerPortrait.vue';
import RoomSheet from './RoomSheet.vue';

const props = defineProps<{
  account: Session;
  disabled: boolean;
  busy: boolean;
  error: string;
  save: (name: string, avatarPath?: string) => Promise<boolean>;
}>();
const emit = defineEmits<{ done: []; clearNotice: [] }>();
const generatedName = /^玩家[A-F0-9]{6}$/.test(props.account.name);
const nickname = ref(generatedName ? '' : props.account.name);
const photo = ref('');
const changes = computed(() => !!photo.value || !!nickname.value.trim() && nickname.value.trim() !== props.account.name);
const mark = computed(() => Array.from(nickname.value.trim() || (generatedName ? '☾' : props.account.name))[0]);

function chooseAvatar(event: { detail?: { avatarUrl?: string } }) {
  if (props.busy || !event.detail?.avatarUrl) return;
  photo.value = event.detail.avatarUrl;
  emit('clearNotice');
}
function close() {
  if (!props.busy) emit('done');
}
async function submit(event: Event) {
  if (props.disabled) return;
  const name = submittedNickname(event) || props.account.name;
  if (!photo.value && name === props.account.name) return close();
  if (await props.save(name, photo.value || undefined)) emit('done');
}
</script>

<template>
  <RoomSheet title="设置游戏资料" compact :locked="busy" @close="close">
    <view class="profile-intro">选用微信头像和昵称，让好友在座位图上认出你。</view>
    <form @submit="submit">
      <view class="profile-form">
        <button class="photo-choice" open-type="chooseAvatar" :disabled="busy" hover-class="none" @chooseavatar="chooseAvatar">
          <view class="portrait-frame"><PlayerPortrait :src="photo || avatarUrl(account.avatarKey)" :label="mark" /></view>
          <view class="photo-copy">
            <text class="photo-title">{{ photo || account.avatarKey ? '更换微信头像' : '选择微信头像' }}</text>
            <text class="photo-caption">{{ photo ? '已选择，确认后保存' : account.avatarKey ? '已带入你的游戏头像' : '选填 · 用于同房座位展示' }}</text>
          </view>
          <text class="chevron" aria-hidden="true">›</text>
        </button>
        <view class="nickname-field">
          <text class="field-label">游戏昵称</text>
          <input v-model="nickname" name="nickname" type="nickname" class="nickname-input" aria-label="游戏昵称"
            maxlength="12" :disabled="busy" placeholder="点此选用微信昵称" confirm-type="done" :cursor-spacing="18" />
          <text class="field-hint">点击输入框，可选用键盘上方的微信昵称。</text>
        </view>
        <view v-if="error" class="profile-error" role="alert">{{ error }}</view>
        <button class="continue-button" form-type="submit" :disabled="disabled">{{ busy ? '正在保存…' : changes ? '保存并进入' : '继续进入' }}</button>
        <button class="skip-button" :disabled="busy" @tap="close">稍后设置</button>
      </view>
    </form>
  </RoomSheet>
</template>

<style scoped>
.profile-intro { color: var(--ww-muted); font-size: 13px; line-height: 1.6; margin: 2px 0 16px; }
.profile-form { display: flex; flex-direction: column; gap: 15px; }
.photo-choice { margin: 0; padding: 13px; display: flex; align-items: center; gap: 12px; text-align: left; border: 1px solid var(--ww-divider); border-radius: var(--ww-radius); background: var(--ww-raised); }
.portrait-frame { width: 52px; height: 52px; flex: none; border: 1px solid var(--ww-accent); border-radius: 50%; background: var(--ww-active); color: var(--ww-accent); font-size: 23px; font-weight: 650; }
.photo-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; line-height: 1.5; }
.photo-title { color: var(--ww-ink); font-size: 15px; font-weight: 650; }
.photo-caption, .field-hint { color: var(--ww-muted); font-size: 12px; }
.chevron { color: var(--ww-accent); font-size: 24px; }
.nickname-field { display: flex; flex-direction: column; gap: 7px; }
.field-label { color: var(--ww-ink); font-size: 13px; font-weight: 600; }
.nickname-input { min-width: 0; height: 46px; padding: 0 12px; border: 1px solid var(--ww-input-line); border-radius: var(--ww-radius-sm); background: var(--ww-field); color: var(--ww-ink); font-size: 15px; }
.continue-button { width: 100%; margin: 0; min-height: 46px; line-height: 44px; border-radius: var(--ww-radius-sm); background: var(--ww-accent); color: var(--ww-on-accent); font-size: 15px; font-weight: 650; }
.skip-button { align-self: center; min-height: 40px; line-height: 40px; margin: -9px 0 -3px; padding: 0 18px; background: transparent; color: var(--ww-muted); font-size: 13px; }
.profile-error { padding: 9px 11px; border-radius: var(--ww-radius-sm); color: #ffe3bd; background: #382d1f; font-size: 13px; }
.photo-choice:not([disabled]):active { background: var(--ww-hover); }
.photo-choice[disabled] { background: var(--ww-raised); }
.skip-button[disabled] { background: transparent; color: var(--ww-muted); }
.continue-button:not([disabled]):active { background: var(--ww-accent-hover); }
.nickname-input:focus { border-color: var(--ww-accent); }
.continue-button[disabled] { background: #29362c; color: #b1b6a2; }
</style>
