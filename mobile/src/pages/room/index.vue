<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onHide, onLoad, onShareAppMessage, onShow, onUnload } from '@dcloudio/uni-app';
import RoomSetup from '../../components/RoomSetup.vue';
import { useRoom } from '../../room';
import { inviteCode } from '../../protocol';
import type { Player } from '../../protocol';

const { session, state, status, feedback, error, busy, resume, pause, authenticate, enter, createRoom, action, logout } = useRoom();
const email = ref('');
const password = ref('');
const name = ref('');
const code = ref('');
const scannedCode = ref('');
const register = ref(false);
const creating = ref(false);
const roleVisible = ref(false);
const judgeRolesVisible = ref(false);
const unavailable = computed(() => status.value !== 'online' || busy.value);
const me = computed(() => state.value?.me);
const phase = computed(() => state.value?.phase || '');
const priv = computed(() => state.value?.private);
const lobby = computed(() => !!state.value && !state.value.gameStarted);
const exile = computed(() => ['dayVote', 'votePk'].includes(phase.value));
const sheriff = computed(() => ['sheriffVote', 'sheriffPk'].includes(phase.value));
const voted = computed(() => exile.value ? priv.value?.hasVoted : sheriff.value && priv.value?.sheriffHasVoted);
const canVote = computed(() => exile.value ? priv.value?.canVote : sheriff.value && priv.value?.sheriffCanVote);
const canHeal = computed(() => {
  const witch = priv.value?.witch;
  return phase.value === 'nightWitch' && me.value?.alive && witch?.healLeft && !witch.actedTonight && witch.killTarget
    && (witch.canSelfHeal || witch.killTarget !== me.value?.seat);
});
const seatStatus = computed(() => new Map(state.value?.activity.seats.map(item => [item.seat, item])));
const seated = computed(() => state.value?.players.filter(player => player.name).length || 0);
const phaseNames: Record<string, string> = {
  roleReveal: '确认身份', nightGuard: '守卫行动', nightWolves: '狼人行动', nightWitch: '女巫行动',
  nightSeer: '预言家行动', dayStart: '天亮', sheriffDeclare: '警长竞选', sheriffSpeech: '警上发言',
  sheriffVote: '警长投票', sheriffPk: '警长 PK', dayTalk: '白天发言', dayVote: '放逐投票', votePk: '放逐 PK',
  lastWords: '遗言', hunterShoot: '猎人行动', sheriffHandoff: '移交警徽',
};
const title = computed(() => {
  if (lobby.value) return '房间大厅';
  const winner = state.value?.gameOver?.winners;
  if (winner) return winner === 'wolf' ? '狼人阵营获胜' : '好人阵营获胜';
  return phaseNames[phase.value] || '游玩房间';
});
const connectionLabel = computed(() => status.value === 'online' ? '在线' : status.value === 'connecting' ? '正在同步…' : '连接中断');
const actionHeading = computed(() => {
  if (canVote.value && !voted.value) return '点选座位投票';
  if (phase.value === 'nightGuard' && me.value?.role === 'guard' && !priv.value?.guardActed) return '点选座位守护';
  if (phase.value === 'nightWolves' && me.value?.isWolf && me.value?.alive) return '点选狼队投票目标';
  if (phase.value === 'nightSeer' && me.value?.role === 'seer' && !priv.value?.seerResult) return '点选座位查验';
  if (phase.value === 'nightWitch' && priv.value?.witch?.poisonLeft && !priv.value.witch.actedTonight) return '点选用毒目标';
  if (priv.value?.canShoot) return '点选座位开枪';
  if (phase.value === 'sheriffHandoff' && me.value?.seat === state.value?.phaseState.seat) return '点选警徽接收人';
  if (phase.value === 'dayTalk' && me.value?.isHost) return '点选座位指定发言者';
  return state.value?.activity.label;
});
watch(() => state.value?.phaseId, () => { roleVisible.value = false; });
watch(state, room => { if (room) creating.value = false; });
watch([status, busy, scannedCode], ([connection, submitting, invite]) => {
  if (connection !== 'online' || submitting || !invite) return;
  scannedCode.value = '';
  if (!state.value) void enter(invite);
});
onLoad(options => { code.value = inviteCode(options?.room || ''); });
onShow(resume);
function hide() { roleVisible.value = false; judgeRolesVisible.value = false; pause(); }
onHide(hide);
onUnload(hide);
// #ifdef MP-WEIXIN
onShareAppMessage(() => ({
  title: state.value ? `加入狼人杀房间 ${state.value.roomCode}` : '狼人杀 · 月夜俱乐部',
  path: '/pages/room/index' + (state.value ? '?room=' + state.value.roomCode : ''),
}));
// #endif

function signIn() {
  if (!email.value.trim() || !password.value) { error.value = '请输入邮箱和密码'; return; }
  void authenticate(register.value ? 'register' : 'login', { email: email.value.trim(), password: password.value, name: name.value })
    .then(ok => { if (ok) password.value = ''; });
}
function join() {
  const valid = inviteCode(code.value);
  if (!valid) { error.value = '请输入 6 位房间号'; return; }
  void enter(valid);
}
function scan() {
  // #ifndef H5
  uni.scanCode({ scanType: ['qrCode'], success: ({ result }) => {
    code.value = inviteCode(result);
    if (code.value) scannedCode.value = code.value;
    else error.value = '二维码中没有有效的房间号';
  } });
  // #endif
}
function copyInvite() {
  if (state.value) uni.setClipboardData({ data: state.value.roomCode });
}
function seatName(seat: number) {
  const player = state.value?.players.find(item => item.seat === seat);
  return player?.name ? `${player.name}（${seat}号）` : `${seat}号`;
}
function seatLabel(player: Player) {
  if (state.value?.gameOver) return player.roleName;
  if (judgeRolesVisible.value) return state.value?.judge?.players?.[player.seat - 1]?.roleName;
  if (!player.connected) return '离线';
  return seatStatus.value.get(player.seat)?.label || (player.alive ? '在线' : '出局');
}
const myVote = computed(() => {
  if (!voted.value || !priv.value) return '';
  const seat = exile.value ? priv.value.myVote : priv.value.sheriffMyVote;
  return seat ? '已投给 ' + seatName(seat) : '已弃票';
});
function confirm(title: string, content: string, event: string, payload: object, label?: string) {
  const phaseId = state.value?.phaseId;
  uni.showModal({ title, content, confirmColor: '#355847', success: result => {
    if (result.confirm && phaseId === state.value?.phaseId) void action(event, payload, label, phaseId);
    else if (result.confirm) error.value = '阶段已变化，请查看当前状态';
  } });
}
function vote(target: number) {
  confirm('确认投票', target ? `投给 ${seatName(target)}？提交后不可修改。` : '确定弃票？提交后不可修改。',
    exile.value ? 'exileVote' : 'sheriffVote', { target }, target ? '投票已提交' : '已弃票');
}
function canTap(player: Player) {
  const room = state.value;
  if (!room || unavailable.value || room.gameOver) return false;
  const { me, private: info, phase, phaseState } = room;
  if (lobby.value) return !me.isJudge && player.name === null;
  if (!player.name || !player.alive) return false;
  const other = player.seat !== me.seat;
  if (canVote.value && !voted.value && other && !player.idiotFlipped) {
    const candidates = phase === 'dayVote' ? undefined : phase === 'sheriffVote' ? phaseState.candidates : phaseState.pkCandidates;
    return candidates ? candidates.includes(player.seat) : phase === 'dayVote';
  }
  if (phase === 'dayTalk' && (me.isHost || me.isJudge)) return true;
  if (phase === 'hunterShoot') return info.canShoot && other;
  if (phase === 'sheriffHandoff') return phaseState.seat === me.seat && other;
  if (!me.alive) return false;
  if (phase === 'nightGuard' && me.role === 'guard') return !info.guardActed && player.seat !== info.guardLastTarget;
  if (phase === 'nightWolves' && me.isWolf) return other && !me.wolfTeammates.includes(player.seat);
  if (phase === 'nightWitch' && info.witch?.poisonLeft) return other && !info.witch.actedTonight;
  return phase === 'nightSeer' && me.role === 'seer' && other && !info.seerResult && !info.seerHistory.some(result => result.seat === player.seat);
}
function tapSeat(player: Player) {
  if (!canTap(player)) return;
  const target = player.seat;
  if (lobby.value) return void action('sit', { seat: target }, `已入座 · ${target}号`);
  if (canVote.value) return vote(target);
  switch (phase.value) {
    case 'dayTalk': return void action('setSpeaker', { seat: target });
    case 'sheriffHandoff': return confirm('移交警徽', `把警徽交给 ${seatName(target)}？`, 'handoff', { mode: 'pass', target });
    case 'hunterShoot': return confirm('确认开枪', `对 ${seatName(target)} 开枪？`, 'shoot', { target });
    case 'nightWitch': return confirm('确认用毒', `对 ${seatName(target)} 使用毒药？提交后不可撤销。`, 'nightAction', { type: 'witchAct', kind: 'poison', target });
    case 'nightWolves': return confirm('确认狼队投票', `选择 ${seatName(target)}？`, 'nightAction', { type: 'wolfKill', target });
    case 'nightGuard': return void action('nightAction', { type: 'guardProtect', target });
    case 'nightSeer': return void action('nightAction', { type: 'seerCheck', target });
  }
}
</script>

<template>
  <view class="screen">
    <view class="top-line">
      <text class="brand">☾ 月夜俱乐部</text>
      <text class="connection" :class="{ online: status === 'online' }">{{ connectionLabel }}</text>
    </view>
    <view v-if="feedback || error" class="notice" :class="{ warning: error }">
      <text>{{ error || feedback }}</text>
    </view>

    <view v-if="!session" class="panel stack">
      <text class="heading">{{ register ? '创建账号' : '登录狼人杀' }}</text>
      <input v-model="email" class="field" type="text" placeholder="邮箱" />
      <input v-model="password" class="field" password placeholder="密码" />
      <input v-if="register" v-model="name" class="field" placeholder="昵称" maxlength="20" />
      <button class="primary" :disabled="unavailable" @tap="signIn">{{ busy ? '正在提交…' : register ? '注册并登录' : '登录' }}</button>
      <button class="secondary" @tap="register = !register">{{ register ? '已有账号，去登录' : '注册账号' }}</button>
    </view>

    <RoomSetup v-else-if="!state && creating" :account-name="session.name" :disabled="unavailable" :busy="busy"
      @back="creating = false" @create="createRoom" />

    <view v-else-if="!state" class="panel stack">
      <text class="heading">加入房间</text>
      <input v-model="code" class="field" placeholder="输入 6 位房间号" maxlength="6" />
      <button class="primary" :disabled="unavailable" @tap="join">加入房间</button>
      <!-- #ifndef H5 -->
      <button class="secondary" :disabled="unavailable" @tap="scan">扫描房间二维码</button>
      <!-- #endif -->
      <button class="secondary" :disabled="unavailable" @tap="creating = true">创建房间</button>
      <button class="quiet" :disabled="unavailable" @tap="logout">退出登录</button>
    </view>

    <template v-else>
      <view class="room-title">
        <view class="title-text">
          <text class="heading">{{ title }}</text>
          <text class="subtle">{{ lobby ? `已入座 ${seated} / ${state.players.length}` : state.day ? `第 ${state.day} 天` : '' }}</text>
        </view>
        <button class="quiet room-code" @tap="copyInvite">{{ state.roomCode }}</button>
      </view>
      <view class="panel board">
        <view class="board-title">
          <text>{{ lobby ? '选择座位' : actionHeading }}</text>
          <text class="subtle">{{ me?.seat ? `你是 ${me.seat} 号` : me?.isJudge ? '法官' : '' }}</text>
        </view>
        <view class="seats">
          <button v-for="player in state.players" :key="player.seat" class="seat"
            :class="{ own: player.seat === me?.seat, empty: !player.name, speaking: seatStatus.get(player.seat)?.state === 'speaking' }"
            :disabled="!canTap(player)" @tap="tapSeat(player)">
            <text class="seat-number">{{ player.seat }}</text>
            <text class="seat-name">{{ player.name || '空位' }}</text>
            <text v-if="player.name" class="seat-status"
              :class="{ done: seatStatus.get(player.seat)?.state === 'done' }">
              {{ seatLabel(player) }}
            </text>
          </button>
        </view>
      </view>

      <view v-if="lobby" class="stack">
        <button v-if="me?.isHost || me?.isJudge" class="primary" :disabled="unavailable || !state.canStart.ok" @tap="action('startGame')">开始游戏</button>
        <button v-if="me?.seat" class="secondary" :disabled="unavailable" @tap="action('standUp')">离开座位</button>
        <!-- #ifdef MP-WEIXIN -->
        <button class="secondary" open-type="share">邀请好友</button>
        <!-- #endif -->
        <button class="quiet" :disabled="unavailable" @tap="action('leaveRoom')">退出房间</button>
      </view>
      <view v-else class="stack">
        <view v-if="myVote" class="notice">{{ myVote }}</view>
        <button v-if="canVote && !voted" class="secondary" :disabled="unavailable" @tap="vote(0)">弃票</button>
        <button v-if="phase === 'roleReveal' && !me?.isJudge" class="primary" :disabled="unavailable || priv?.roleReady"
          @tap="action('confirmRole', {}, '身份已确认')">{{ priv?.roleReady ? '已确认身份 ✓' : '我已记住身份' }}</button>
        <view v-if="priv?.canDeclare" class="row">
          <button v-if="phase === 'sheriffDeclare' && !priv.onPodium" class="primary" :disabled="unavailable" @tap="action('declare', { onPodium: true })">上警</button>
          <button v-if="priv.onPodium || (phase === 'sheriffDeclare' && !priv.withdrawn)" class="secondary" :disabled="unavailable" @tap="action('declare', { onPodium: false })">{{ priv.onPodium ? '退水' : '不上警' }}</button>
        </view>
        <button v-if="canHeal" class="secondary" :disabled="unavailable" @tap="action('nightAction', { type: 'witchAct', kind: 'heal', target: priv?.witch?.killTarget })">使用解药救 {{ seatName(priv?.witch?.killTarget || 0) }}</button>
        <view v-if="priv?.seerResult" class="notice">本夜查验 · {{ seatName(priv.seerResult.seat) }} · {{ priv.seerResult.camp === 'wolf' ? '狼人' : '好人' }}</view>
        <button v-if="priv?.canShoot" class="secondary" :disabled="unavailable" @tap="confirm('放弃开枪', '确定放弃开枪？', 'shoot', { target: 0 })">放弃开枪</button>
        <button v-if="phase === 'sheriffHandoff' && me?.seat === state.phaseState.seat" class="secondary" :disabled="unavailable" @tap="confirm('撕毁警徽', '撕毁后无人继承警徽。', 'handoff', { mode: 'tear' })">撕毁警徽</button>
        <button v-if="priv?.canEndSpeech" class="primary" :disabled="unavailable" @tap="action('finishSpeech')">结束我的发言</button>
        <button v-if="priv?.canEndPhase" class="primary" :disabled="unavailable"
          @tap="phase === 'dayTalk' && state.phaseState.speakerSeat ? confirm('开始放逐投票', '还有玩家在发言，确定进入投票？', 'endPhase', {}) : action('endPhase')">
          {{ phase === 'dayTalk' ? '进入放逐投票' : phase === 'nightWitch' ? '本夜不用药' : '结束本阶段' }}
        </button>
        <button v-if="me?.isJudge && !state.gameOver" class="primary" :disabled="unavailable"
          @tap="confirm('推进阶段', '确认本阶段操作已完成？', 'judge', { cmd: 'advance' })">确认并进入下一阶段</button>
        <button v-if="me?.isJudge && !state.gameOver" class="secondary" :disabled="unavailable"
          @tap="judgeRolesVisible = !judgeRolesVisible">{{ judgeRolesVisible ? '收起全员身份' : '查看全员身份' }}</button>
        <button v-if="me?.roleName && !state.gameOver" class="secondary" :disabled="unavailable"
          @touchstart="roleVisible = true" @touchend="roleVisible = false" @touchcancel="roleVisible = false"
          @mousedown="roleVisible = true" @mouseup="roleVisible = false" @mouseleave="roleVisible = false">按住查看我的身份</button>
        <view v-if="roleVisible && status === 'online'" class="notice role">
          <text>{{ me?.roleName }}</text>
          <text class="subtle">{{ me?.roleDesc }}</text>
        </view>
        <button v-if="state.gameOver && me?.isHost" class="primary" :disabled="unavailable" @tap="action('restart')">返回大厅，再来一局</button>
        <button v-if="state.gameOver" class="quiet" :disabled="unavailable" @tap="action('leaveRoom')">退出房间</button>
      </view>
    </template>
  </view>
</template>

<style scoped>
.screen { max-width: 520px; margin: 0 auto; padding: 12px 16px calc(24px + env(safe-area-inset-bottom)); }
.top-line, .room-title, .board-title, .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.top-line { padding: 9px 0 13px; margin-bottom: 12px; border-bottom: 1px solid #465044; }
.brand { color: #dfc483; font-size: 15px; font-weight: 600; }
.connection, .subtle { font-size: 12px; color: #b4bcae; }
.online, .done { color: #a3d7ad; }
.title-text, .stack { display: flex; flex-direction: column; gap: 8px; }
.room-title { margin: 14px 0; }
.heading { font-size: 24px; font-weight: 700; }
.panel { padding: 14px; border: 1px solid #495244; border-radius: 16px; background: #172820; }
.board { margin-bottom: 12px; }
.board-title { font-weight: 600; margin-bottom: 12px; }
.seats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
.seat { background: #22362c; border: 1px solid #4e6151; border-radius: 10px; color: #eee1bf; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 68px; padding: 5px; }
.seat[disabled] { background: #1c2d25; color: #c9c8b8; }
.seat.own, .seat.speaking { border-color: #e0c781; background: #373d2d; color: #f8e6af; }
.seat.empty { border-style: dashed; }
.seat-number { font-size: 15px; font-weight: 700; line-height: 18px; }
.seat-name { font-size: 13px; line-height: 17px; width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.seat-status { font-size: 10px; line-height: 14px; }
.field { border: 1px solid #57695b; border-radius: 9px; background: #101d18; color: #fff0ce; padding: 0 12px; height: 42px; font-size: 15px; }
button { width: 100%; margin: 0; font-size: 14px; }
.primary, .secondary { min-height: 42px; line-height: 40px; border-radius: 10px; font-weight: 600; }
.primary { background: #e3c787; color: #212c20; }
.secondary { background: #243a30; color: #f8e6bc; border: 1px solid #5b6958; }
.primary[disabled], .secondary[disabled] { background: #28382d; color: #b1b5a4; }
.quiet { background: transparent; color: #dfc483; font-size: 12px; padding: 0 8px; }
.room-code { width: auto; border: 1px solid #685d40; font-variant-numeric: tabular-nums; letter-spacing: 2px; }
.notice { padding: 9px 12px; background: #233b2e; border: 1px solid #4b6853; color: #cee6cc; border-radius: 8px; font-size: 13px; }
.warning { color: #ffe1b2; background: #392d1e; border-color: #7c6743; }
.role { display: flex; flex-direction: column; gap: 4px; }
</style>
