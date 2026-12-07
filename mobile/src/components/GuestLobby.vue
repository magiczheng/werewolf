<script setup lang="ts">
import { computed, ref } from 'vue';
import { ROLE_KEYS, ROLE_META } from '../../../public/js/constants.js';
import SeatTable from './SeatTable.vue';

defineProps<{ invite: string }>();
defineEmits<{ login: []; room: [mode: 'create' | 'join']; policy: [kind: 'privacy' | 'terms'] }>();

const panel = ref<'demo' | 'roles' | 'rules' | null>(null);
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
  <view class="guest">
    <view class="guest-hero" :class="{ compact: panel }">
      <image class="guest-art" src="/static/club-night.jpg" mode="aspectFill" />
      <view class="guest-shade" />
      <view class="hero-copy"><text class="guest-title">月夜俱乐部</text><text class="subtle">狼人杀 · 线下聚会助手</text></view>
    </view>
    <view v-if="!panel" class="stack">
      <view class="panel intro">
        <view><text class="title">先试玩一轮</text><text class="subtle detail">选座位、投一票，看看票型结果。游客可直接体验。</text></view>
        <button class="primary" @tap="reset(); panel = 'demo'">试玩投票</button>
      </view>
      <view class="row">
        <button class="secondary" @tap="panel = 'roles'">角色图鉴</button>
        <button class="secondary" @tap="panel = 'rules'">玩法说明</button>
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
      <view class="row">
        <button class="legal-link" @tap="$emit('policy', 'terms')">用户服务协议</button>
        <button class="legal-link" @tap="$emit('policy', 'privacy')">隐私政策</button>
      </view>
    </view>

    <view v-else class="stack">
      <view class="section-head">
        <text class="title">{{ panel === 'demo' ? '投票试玩' : panel === 'roles' ? '角色图鉴' : '玩法说明' }}</text>
        <button class="secondary back" @tap="panel = null">返回首页</button>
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
  </view>
</template>

<style scoped>
.legal-link { margin: 0; padding: 8px 3px; font-size: 12px; color: #c3cdbf; background: transparent; line-height: 1.5; }
.legal-link::after { border: 0; }
.guest,.stack,.intro,.access,.demo,.result { display:flex; flex-direction:column; gap:10px; }
.guest-hero { position:relative; min-height:137px; overflow:hidden; border:1px solid #a58b5759; border-radius:15px; background:#172b24; }
.guest-hero.compact { min-height:76px; }
.compact .hero-copy { bottom:10px; }
.compact .guest-title { font-size:20px; }
.guest-art,.guest-shade { position:absolute; inset:0; width:100%; height:100%; }
.guest-shade { background:linear-gradient(90deg,#0c1a15e8,#0c1a1544); }
.hero-copy { position:absolute; left:14px; bottom:15px; display:grid; gap:4px; }
.guest-title { font-size:27px; font-weight:750; color:#f8e7bb; }
.panel { padding:12px; border:1px solid #a98b535c; border-radius:13px; background:#17281f; }
.title { color:#f1e0b7; font-size:16px; font-weight:700; }
.subtle { color:#c0cbb9; font-size:13px; line-height:1.55; }
.detail { display:block; margin-top:3px; }
.row,.role-row,.section-head { display:flex; align-items:center; gap:9px; }
.section-head { justify-content:space-between; }
.role-art { width:44px; height:50px; flex:none; border-radius:7px; }
button { min-height:44px; line-height:42px; margin:0; font-size:14px; font-weight:650; border-radius:9px; }
.row button { flex:1; }
.primary { color:#241d10; background:#e8c982; }
.primary[disabled] { color:#bbbfae; background:#28392e; }
.secondary { color:#e9d7ad; background:#22362b; border:1px solid #a58b576b; }
.back { padding:0 10px; font-size:13px; }
.result { color:#eadab4; font-size:14px; }
</style>
