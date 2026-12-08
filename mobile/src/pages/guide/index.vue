<script setup lang="ts">
import { computed, ref } from 'vue';
import { ROLE_KEYS, ROLE_META } from '../../../../public/js/constants.js';
import SeatTable from '../../components/SeatTable.vue';
import { onLoad, onShareAppMessage } from '@dcloudio/uni-app';
import { guidePath, guideTitles, type Guide } from '../../guide';

const panel = ref<Guide>('rules');
onLoad(options => {
  const topic = options?.topic;
  if (topic === 'demo' || topic === 'roles') panel.value = topic;
  uni.setNavigationBarTitle({ title: guideTitles[panel.value] });
});
onShareAppMessage(() => ({
  title: guideTitles[panel.value] + ' · 月夜俱乐部',
  path: guidePath(panel.value),
  imageUrl: '/static/club-night.jpg',
}));
function returnHome() {
  if (getCurrentPages().length > 1) uni.navigateBack();
  else uni.reLaunch({ url: '/pages/room/index' });
}

const selected = ref<number | null>(null);
const submitted = ref(false);
const roles = ROLE_KEYS.map(key => ({ key, ...ROLE_META[key as keyof typeof ROLE_META] }));
const players = ['你', '小满', '南风', '月白', '青禾', '归林', '山茶', '晚钟', '白露'];
const exampleVotes = [null, 4, 4, 5, 4, 5, 5, 4, 4];
const seats = computed(() => players.map((name, index) => ({
  player: { seat: index + 1, name, alive: true, connected: true, roleName: null },
  own: index === 0, status: index === 0 ? (submitted.value ? '已投票' : '待投票') : '已投票',
  activity: index === 0 && !submitted.value ? 'pending' : 'done',
  enabled: index > 0 && !submitted.value,
  selected: selected.value === index + 1,
})));
const result = computed(() => {
  if (!submitted.value) return [];
  const totals = new Map<number, number>();
  for (const vote of [selected.value, ...exampleVotes.slice(1)]) {
    if (vote !== null) totals.set(vote, (totals.get(vote) || 0) + 1);
  }
  return [...totals].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
});
function reset() {
  selected.value = null;
  submitted.value = false;
}
function submit() {
  if (selected.value === null || submitted.value) return;
  submitted.value = true;
}
</script>

<template>
  <view class="guide">
    <view class="section-head">
      <text class="heading">{{ panel === 'demo' ? '放逐投票' : panel === 'roles' ? '角色与技能' : '从入座到结算' }}</text>
      <button class="secondary back" @tap="returnHome">返回首页</button>
    </view>
    <template v-if="panel === 'demo'">
      <view class="panel demo">
        <text class="subtle">{{ submitted ? '本轮票型已揭晓，下方可以查看结果。' : '本地示例 · 点选一位玩家，再提交投票。' }}</text>
        <SeatTable :seats="seats" :night="false" :lobby="false" :finished="false" :sitting-seat="null" :locked="submitted" @choose="selected = $event" />
        <button v-if="!submitted" class="primary" :disabled="selected === null" @tap="submit">
          {{ selected === null ? '请先选择座位' : '投给 ' + players[selected - 1] + '（' + selected + '号）' }}
        </button>
        <view v-else class="result" aria-live="polite">
          <text class="title">投票结果</text>
          <text v-for="[seat, total] in result" :key="seat">{{ players[seat - 1] }}（{{ seat }}号） · {{ total }} 票</text>
          <button class="secondary" @tap="reset">再试一次</button>
        </view>
      </view>
    </template>
    <view v-else-if="panel === 'roles'" class="stack">
      <view v-for="role in roles" :key="role.key" class="panel role-row">
        <image class="role-art" :src="'/static/roles/' + role.key + '.jpg'" mode="aspectFill" />
        <view><text class="title">{{ role.name }}</text><text class="subtle detail">{{ role.sub }}</text></view>
      </view>
    </view>
    <view v-else class="panel rules stack">
      <view><text class="title">入座与身份</text><text class="subtle detail">常见 9 人局由 3 名狼人、3 名村民和 3 名神职组成。入座开局后，每位玩家私下确认自己的身份。</text></view>
      <view><text class="title">夜晚行动</text><text class="subtle detail">狼人选择目标，预言家查验，女巫可按规则救人或用毒。请在轮到自己时操作。</text></view>
      <view><text class="title">白天发言与投票</text><text class="subtle detail">讨论后投票放逐一名玩家。最高票平票时进入 PK，PK 候选人不参与本轮投票。</text></view>
      <view><text class="title">胜负判定</text><text class="subtle detail">狼人全部出局时好人获胜。默认屠边规则下，所有平民或所有神职出局时狼人获胜。</text></view>
    </view>
  </view>
</template>

<style scoped>
.guide { box-sizing: border-box; max-width: 540px; margin: 0 auto; padding: 12px 16px calc(16px + env(safe-area-inset-bottom)); }
.guide, .stack, .demo, .result { display: flex; flex-direction: column; gap: 10px; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.heading { font-size: 23px; color: var(--ww-ink); font-weight: 750; }
.panel { padding: var(--ww-space-3); border: 1px solid var(--ww-divider); border-radius: var(--ww-radius); background: var(--ww-surface); }
.title { color: var(--ww-ink); font-size: 16px; font-weight: 700; }
.subtle { color: var(--ww-muted); font-size: 13px; line-height: 1.55; }
.detail { display: block; margin-top: 3px; }
.role-row { display: flex; align-items: center; gap: 10px; }
.role-art { width: 45px; height: 50px; flex: none; border-radius: 7px; }
button { min-height: 44px; line-height: 42px; margin: 0; font-size: 14px; font-weight: 650; border-radius: var(--ww-radius-sm); }
.primary { color: var(--ww-on-accent); background: var(--ww-accent); }
.primary[disabled] { color: #bbbfae; background: #28392e; }
.secondary { color: var(--ww-ink); background: var(--ww-raised); border: 1px solid var(--ww-line); }
.back { padding: 0 12px; font-size: 13px; }
.result { color: #eadab4; font-size: 14px; }
.primary:not([disabled]):active { background: var(--ww-accent-hover); }
.secondary:active { background: var(--ww-hover); }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) {
  .primary:not([disabled]):hover { background: var(--ww-accent-hover); }
  .secondary:hover { background: var(--ww-hover); }
}
/* #endif */
</style>
