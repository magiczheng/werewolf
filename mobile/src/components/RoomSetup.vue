<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  DEFAULT_BOARDS, DEFAULT_PLAYER_COUNT, DEFAULT_RULES, PLAYER_COUNTS, ROLE_KEYS, ROLE_META, RULES_LABELS,
} from '../../../public/js/constants.js';
import { ROLE_LIMITS, summarizeBoard } from '../../../public/js/gameRules.js';
import type { RoomSettings } from '../protocol';

const props = defineProps<{ accountName: string; disabled: boolean; busy: boolean; guest?: boolean }>();
const emit = defineEmits<{ create: [name: string, settings: RoomSettings] }>();
const boards: Record<number, Record<string, number>> = DEFAULT_BOARDS;
const nickname = ref(props.accountName);
watch(() => props.accountName, (value, previous) => {
  if (nickname.value === previous) nickname.value = value;
});
const settings = ref<RoomSettings>({
  playerCount: DEFAULT_PLAYER_COUNT, judgeMode: false,
  roles: { ...boards[DEFAULT_PLAYER_COUNT] }, rules: { ...DEFAULT_RULES },
});
const countLabels = PLAYER_COUNTS.map(count => count + ' 人');
const countIndex = computed(() => PLAYER_COUNTS.indexOf(settings.value.playerCount));
const board = computed(() => summarizeBoard(settings.value.roles, settings.value.playerCount));
const draft = ref<Pick<RoomSettings, 'roles' | 'rules'> | null>(null);
const draftBoard = computed(() => summarizeBoard(draft.value?.roles ?? settings.value.roles, settings.value.playerCount));
const tab = ref<'roles' | 'rules'>('roles');
const roleOptions = (ROLE_KEYS as (keyof typeof ROLE_META)[]).map(key => ({ key, name: ROLE_META[key].name, limit: ROLE_LIMITS[key] }));

function changeCount(event: { detail: { value: number | string } }) {
  const count = PLAYER_COUNTS[Number(event.detail.value)];
  if (count && count !== settings.value.playerCount) {
    settings.value.playerCount = count;
    settings.value.roles = { ...boards[count] };
  }
}

function openSettings() {
  tab.value = 'roles';
  draft.value = { roles: { ...settings.value.roles }, rules: { ...settings.value.rules } };
}

function changeRole(key: string, delta: number, limit: number) {
  if (!draft.value) return;
  const count = (draft.value.roles[key] || 0) + delta;
  if (count >= 0 && count <= limit) draft.value.roles[key] = count;
}

function toggleRule(key: string) {
  if (draft.value) draft.value.rules[key] = !draft.value.rules[key];
}

function applySettings() {
  if (!draft.value || !draftBoard.value.valid) return;
  settings.value = { ...settings.value, ...draft.value };
  draft.value = null;
}

function submit() {
  const name = nickname.value.trim();
  if ((!name && !props.guest) || !board.value.valid || props.disabled) return;
  emit('create', name, { ...settings.value, roles: { ...settings.value.roles }, rules: { ...settings.value.rules } });
}
</script>

<template>
  <view class="setup">
    <view class="setup-card">
      <view class="setup-field">
        <text class="setup-label">本局昵称</text>
        <input v-model="nickname" class="setup-input" aria-label="本局昵称" :placeholder="guest ? '选填 · 登录后可使用账号昵称' : '你的昵称'" maxlength="12" :disabled="busy || !!draft" confirm-type="go" @confirm="submit" />
      </view>
      <view class="setup-line">
        <view class="setup-field">
          <text class="setup-label">游戏人数</text>
          <picker :range="countLabels" :value="countIndex" :disabled="busy" @change="changeCount">
            <view class="setup-input setup-picker">{{ settings.playerCount }} 人 <text>⌄</text></view>
          </picker>
        </view>
        <view class="setup-field">
          <text class="setup-label">主持方式</text>
          <view class="setup-segments">
            <button class="segment-btn" :class="{ selected: !settings.judgeMode }" :aria-pressed="!settings.judgeMode" :disabled="busy" @tap="settings.judgeMode = false">自动</button>
            <button class="segment-btn" :class="{ selected: settings.judgeMode }" :aria-pressed="settings.judgeMode" :disabled="busy" @tap="settings.judgeMode = true">法官</button>
          </view>
        </view>
      </view>
      <button class="setup-detail" :disabled="busy" @tap="openSettings">
        <text>角色与规则</text>
        <text class="setup-count">{{ board.wolves }} 狼 · {{ board.gods }} 神 · {{ board.villagers }} 民</text>
        <text class="setup-chevron">›</text>
      </button>
      <button class="setup-primary" :class="{ 'is-disabled': disabled || (!guest && !nickname.trim()) || !board.valid }" :disabled="disabled || (!guest && !nickname.trim()) || !board.valid" @tap="submit">
        {{ guest ? '登录后创建' : busy ? '正在创建…' : '创建房间' }}
      </button>
    </view>

    <view v-if="draft" class="setup-overlay">
      <view class="setup-mask" @tap="draft = null" @touchmove.stop.prevent />
      <view class="setup-sheet" role="dialog" aria-modal="true" aria-label="角色与规则">
        <view class="setup-header">
          <text class="setup-title">角色与规则</text>
          <button class="setup-back" @tap="draft = null">取消</button>
        </view>
        <view class="setup-segments setup-tabs">
          <button class="segment-btn" :class="{ selected: tab === 'roles' }" @tap="tab = 'roles'">角色配置</button>
          <button class="segment-btn" :class="{ selected: tab === 'rules' }" @tap="tab = 'rules'">进阶规则</button>
        </view>
        <scroll-view v-if="tab === 'roles'" class="setup-sheet-body" scroll-y>
          <view v-for="role in roleOptions" :key="role.key" class="setup-row">
            <view class="setup-role"><image class="setup-role-art" :src="'/static/roles/' + role.key + '.jpg'" mode="aspectFill" /><text>{{ role.name }}</text></view>
            <view class="setup-stepper">
              <button class="stepper-btn" :class="{ 'is-disabled': !draft.roles[role.key] }" :aria-label="'减少' + role.name" :disabled="!draft.roles[role.key]" @tap="changeRole(role.key, -1, role.limit)">−</button>
              <text class="stepper-value">{{ draft.roles[role.key] || 0 }}</text>
              <button class="stepper-btn" :class="{ 'is-disabled': draft.roles[role.key] >= role.limit }" :aria-label="'增加' + role.name" :disabled="draft.roles[role.key] >= role.limit" @tap="changeRole(role.key, 1, role.limit)">+</button>
            </view>
          </view>
        </scroll-view>
        <scroll-view v-else class="setup-sheet-body" scroll-y>
          <view v-for="[key, label] in RULES_LABELS" :key="key" class="setup-row">
            <text>{{ label }}</text>
            <switch :checked="Boolean(draft.rules[key])" color="#9e884f" @change="toggleRule(key)" />
          </view>
        </scroll-view>
        <text v-if="tab === 'roles' || !draftBoard.valid" class="setup-total" :class="{ invalid: !draftBoard.valid }" aria-live="polite">
          已配置 {{ draftBoard.total }} / {{ settings.playerCount }} 人{{ draftBoard.valid ? '' : ' · 至少 1 名狼人，且狼人少于好人' }}
        </text>
        <button class="setup-primary" :class="{ 'is-disabled': !draftBoard.valid }" :disabled="!draftBoard.valid" @tap="applySettings">完成</button>
      </view>
    </view>
  </view>
</template>

<style scoped>
.setup, .setup-card { display: flex; flex-direction: column; gap: var(--ww-space-3); }
.setup-header { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.setup-title { font-size: 23px; font-weight: 700; }
.setup-back { width: auto; margin: 0; min-height: 44px; line-height: 42px; padding: 0 10px; color: var(--ww-accent); background: transparent; font-size: 14px; }
.setup-card { padding: var(--ww-space-4); border: 1px solid var(--ww-divider); border-radius: var(--ww-radius); background: var(--ww-surface); }
.setup-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.setup-label { color: var(--ww-muted); font-size: 12px; }
.setup-line { display: grid; grid-template-columns: 1fr 1.35fr; gap: 10px; }
.setup-input, .setup-segments, .setup-detail { border: 1px solid var(--ww-input-line); border-radius: 8px; background: var(--ww-field); color: var(--ww-ink); }
.setup-input { box-sizing: border-box; height: 44px; padding: 0 10px; font-size: 15px; }
.setup-picker { display: flex; align-items: center; justify-content: space-between; }
.setup-segments { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px; }
.segment-btn { margin: 0; border-radius: 5px; min-width: 0; padding: 0 4px; color: var(--ww-muted); background: transparent; font-size: 14px; line-height: 36px; }
.setup-segments .selected { background: var(--ww-active); color: var(--ww-accent); }
.setup-detail { display: flex; justify-content: space-between; align-items: center; width: 100%; min-height: 44px; gap: 6px; margin: 0; padding: 0 10px; font-size: 13px; }
.setup-count { color: var(--ww-quiet); margin-left: auto; font-size: 12px; }
.setup-chevron { color: var(--ww-accent); font-size: 19px; }
.setup-primary { margin: 0; min-height: 44px; line-height: 42px; width: 100%; border: 1px solid transparent; border-radius: var(--ww-radius-sm); background: var(--ww-accent); color: var(--ww-on-accent); font-size: 15px; font-weight: 650; }
.setup-primary.is-disabled { border-color: var(--ww-divider); background: var(--ww-surface); color: var(--ww-quiet); }
.setup-overlay, .setup-mask { position: fixed; inset: 0; }
.setup-overlay { z-index: 50; display: flex; align-items: flex-end; justify-content: center; }
.setup-mask { background: #060d0bd1; }
.setup-sheet { animation: ww-sheet-enter 180ms ease-out both; position: relative; display: flex; flex-direction: column; gap: 9px; box-sizing: border-box; width: 100%; max-width: 530px; padding: 14px 16px calc(12px + env(safe-area-inset-bottom)); border: 1px solid var(--ww-input-line); border-bottom: 0; border-radius: var(--ww-radius-lg) var(--ww-radius-lg) 0 0; background: var(--ww-surface); }
.setup-sheet-body { height: 43vh; height: 43dvh; max-height: 380px; }
.setup-row { display: flex; justify-content: space-between; align-items: center; gap: 10px; min-height: 44px; padding: 4px 0; border-bottom: 1px solid var(--ww-divider); font-size: 14px; }
.setup-role { display: flex; align-items: center; gap: 9px; }
.setup-role-art { width: 34px; height: 34px; border-radius: 7px; }
.setup-stepper { display: flex; gap: 8px; align-items: center; text-align: center; }
.stepper-value { min-width: 18px; }
.stepper-btn { margin: 0; min-width: 44px; line-height: 42px; padding: 0 10px; border: 1px solid var(--ww-input-line); background: var(--ww-raised); color: var(--ww-accent); font-size: 16px; }
.stepper-btn.is-disabled { color: #88968a; background: #19291f; }
.setup-total { font-size: 12px; color: #c3d2bb; }
.setup-total.invalid { color: #ffd09e; }
.setup-input:focus { border-color: var(--ww-accent); }
.setup-detail:active, .stepper-btn:not(.is-disabled):active { background: var(--ww-hover); }
.setup-primary:not(.is-disabled):active { background: var(--ww-accent-hover); }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) {
  .setup-detail:hover, .stepper-btn:not(.is-disabled):hover, .segment-btn:not(.selected):hover { background: var(--ww-hover); }
  .setup-primary:not(.is-disabled):hover { background: var(--ww-accent-hover); }
}
/* #endif */
@media (prefers-reduced-motion: reduce) { .setup-sheet { animation: none; } }
</style>
