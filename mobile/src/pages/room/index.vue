<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onHide, onLoad, onShareAppMessage, onShow, onUnload } from '@dcloudio/uni-app';
import AccountSettings from '../../components/AccountSettings.vue';
import EmailCodeField from '../../components/EmailCodeField.vue';
import RoomSetup from '../../components/RoomSetup.vue';
import SeatTable from '../../components/SeatTable.vue';
import RoomSheet from '../../components/RoomSheet.vue';
import RoomRecords from '../../components/RoomRecords.vue';
import { PHASE_NAME } from '../../../../public/js/constants.js';
import { summarizeBoard } from '../../../../public/js/gameRules.js';
import { useRoom } from '../../room';
import { inviteCode } from '../../protocol';
import type { Player } from '../../protocol';

// #ifdef MP-WEIXIN
import { useVoice } from '../../voice';
import LoginProfile from '../../components/LoginProfile.vue';
import GuestLobby from '../../components/GuestLobby.vue';
import MiniProgramVersion from '../../components/MiniProgramVersion.vue';

const voice = useVoice();
const voicePanel = ref(false);
const loginProfileOpen = ref(false);
// #endif

const {
  session, state, status, feedback, error, busy, pendingAction, emailVerification, emailAccountSettings, passwordChange,
  resume, pause, authenticate, authenticateWeChat, updateProfile, setAvatar, linkEmail, requestEmailCode,
  verifyEmail, changeEmail, changePassword, resetPassword, enter, createRoom, action, logout, deleteAccount,
} = useRoom();
const email = ref('');
const password = ref('');
const confirmPassword = ref('');
const emailCode = ref('');
const name = ref('');
const code = ref('');
const validCode = computed(() => inviteCode(code.value));
const inviteNotice = ref<{ message: string; warning: boolean } | null>(null);
const authStage = ref<'login' | 'register' | 'reset'>('login');
const needsEmailCode = computed(() => emailVerification.value && authStage.value !== 'login');
const loginOpen = ref(true);
const emailMode = ref(true);
// #ifdef MP-WEIXIN
emailMode.value = false;
loginOpen.value = false;
// #endif

const homeTab = ref<'create' | 'join'>('create');
const guestRoom = ref(false);
const consent = ref(false);
const homeVisible = computed(() => Boolean(session.value) || (guestRoom.value && !loginOpen.value));
const accountOpen = ref(false);
const joinName = ref('');
const sheet = ref<'more' | 'records' | 'news' | 'role' | 'roster' | null>(null);
const confirmation = ref<{ title: string; content: string; event: string; payload: object; label?: string; phaseId: string; gameId: string } | null>(null);
const confirmButtons: Record<string, string> = {
  '确认投票': '提交投票', '确认用毒': '使用毒药', '确认使用解药': '使用解药', '确认自爆': '确认自爆',
  '退出房间': '确认退出', '开始放逐投票': '开始投票',
};
const destructiveActions = new Set(['确认用毒', '确认自爆', '退出房间', '确认开枪', '撕毁警徽']);
const selectingBlast = ref(false);
const sittingSeat = ref<number | null>(null);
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
const resultPlayers = computed(() => state.value?.players.filter(player => player.name) || []);
const seated = computed(() => state.value?.players.filter(player => player.name).length || 0);
const phaseNames: Record<string, string> = PHASE_NAME;
const night = computed(() => phase.value.startsWith('night'));
const identity = computed(() => phase.value === 'roleReveal' && me.value?.roleName && !priv.value?.roleReady);
const news = computed(() => state.value?.news?.slice().reverse() || []);
const offlinePlayers = computed(() => state.value?.offlinePlayers || []);
const canRecover = computed(() => !!me.value?.isHost && !state.value?.settings.judgeMode &&
  !lobby.value && !state.value?.gameOver && offlinePlayers.value.length > 0);
const boardSummary = computed(() => {
  const settings = state.value?.settings;
  return settings ? summarizeBoard(settings.roles, settings.playerCount) : null;
});
const activityProgress = computed(() => {
  const activity = state.value?.activity;
  return activity?.total ? activity.completed / activity.total * 100 : 0;
});
const seatTiles = computed(() => (state.value?.players || []).map(player => ({
  player,
  own: player.seat === me.value?.seat,
  status: seatLabel(player) || '',
  activity: seatStatus.value.get(player.seat)?.state || '',
  enabled: canTap(player),
  selected: phase.value === 'nightWolves' && player.seat === priv.value?.wolfVote,
})));
const title = computed(() => {
  if (lobby.value) return '房间大厅';
  const winner = state.value?.gameOver?.winners;
  if (winner) return winner === 'wolf' ? '狼人阵营获胜' : '好人阵营获胜';
  return phaseNames[phase.value] || '游玩房间';
});
const connectionLabel = computed(() => status.value === 'online' ? '在线' : status.value === 'connecting' ? '正在同步…' : '连接中断');
const actionHeading = computed(() => {
  if (selectingBlast.value) return '点选白狼王要带走的玩家';
  if (phase.value === 'roleReveal') return priv.value?.roleReady ? '已确认，等待其他玩家' : '请私下查看并确认你的身份';
  if (priv.value?.canEndSpeech) return '轮到你发言';
  const speaker = state.value?.phaseState.speakerSeat;
  if (speaker) return seatName(speaker) + ' 正在发言';
  if (canVote.value && !voted.value) return '点选座位投票';
  if (phase.value === 'nightGuard' && me.value?.role === 'guard' && !priv.value?.guardActed) return '点选座位守护';
  if (phase.value === 'nightWolves' && me.value?.isWolf && me.value?.alive) return '点选狼队投票目标';
  if (phase.value === 'nightSeer' && me.value?.role === 'seer' && !priv.value?.seerResult) return '点选座位查验';
  if (phase.value === 'nightWitch' && priv.value?.witch?.poisonLeft && !priv.value.witch.actedTonight) return '点选用毒目标';
  if (priv.value?.canShoot) return '点选座位开枪';
  if (phase.value === 'sheriffHandoff' && me.value?.seat === state.value?.phaseState.seat) return '点选警徽接收人';
  if (phase.value === 'dayTalk' && (me.value?.isHost || me.value?.isJudge)) return '点选座位指定发言者';
  return state.value?.activity.label;
});
watch(() => state.value?.phaseId, () => {
  feedback.value = '';
  if (status.value === 'online') error.value = '';
  if (sheet.value === 'role') sheet.value = null;
  selectingBlast.value = false;
  if (confirmation.value) {
    confirmation.value = null;
    if (state.value) error.value = '阶段已变化，请查看当前操作';
  }
});
watch(status, value => {
  if (value !== 'online' && sheet.value === 'role') sheet.value = null;
});
watch(() => session.value?.name, (value, previous) => {
  if (!joinName.value || joinName.value === previous) joinName.value = value || '';
}, { immediate: true });
watch(session, (value, previous) => {
  if (value) return;
  accountOpen.value = false;
  // #ifdef MP-WEIXIN
  if (previous) closeLogin();
  // #endif
});
function clearNotice() { error.value = ''; feedback.value = ''; }
function toggleAccount(open: boolean) {
  clearNotice();
  accountOpen.value = open;
}
function openPolicy(kind: 'privacy' | 'terms') {
  uni.navigateTo({ url: '/pages/legal/index?kind=' + kind });
}
function confirmDeletion() {
  if (unavailable.value) return;
  uni.showModal({
    title: '永久注销账号？',
    content: '微信和邮箱登录身份都会解绑，当前登录会失效。注销后无法恢复原账号。',
    confirmText: '确认注销',
    cancelText: '取消',
    confirmColor: '#a53b38',
    success: async ({ confirm }) => {
      if (confirm && await deleteAccount()) {
        accountOpen.value = false;
        uni.showToast({ title: '账号已注销', icon: 'success' });
      }
    },
  });
}
onLoad(options => {
  code.value = inviteCode(options?.room || '');
  if (code.value) homeTab.value = 'join';
  // #ifdef MP-WEIXIN
  const entry = options?.entry;
  if (code.value || entry === 'create' || entry === 'join') {
    openGuestRoom(code.value ? 'join' : entry);
  }
  // #endif
});
// #ifdef MP-WEIXIN
watch([state, status], ([room, connection]) => voice.observe(room, connection === 'online'));
watch(session, (current, previous) => {
  if (current && !previous) {
    loginOpen.value = false;
    consent.value = false;
  } else if (!current && previous) {
    loginProfileOpen.value = false;
    loginOpen.value = false;
    accountOpen.value = false;
    guestRoom.value = false;
    pause();
  }
});
function openGuestRoom(mode: 'create' | 'join') {
  switchHomeTab(mode);
  guestRoom.value = true;
}
function openLogin() {
  consent.value = false;
  loginOpen.value = true;
  clearNotice();
  resume();
}
function closeLogin() {
  loginOpen.value = false;
  emailMode.value = false;
  changeAuthStage('login');
  email.value = '';
  password.value = '';
  name.value = '';
  pause();
}
async function signInWeChat() {
  if (!allowLogin()) return;
  loginProfileOpen.value = true;
  if (!await authenticateWeChat()) loginProfileOpen.value = false;
}
function finishLoginProfile() {
  if (busy.value) return;
  loginProfileOpen.value = false;
  clearNotice();
}
function changeVoice(event: Event) {
  voice.setEnabled((event as CustomEvent<{ value: boolean }>).detail.value);
}
function showVoice() {
  sheet.value = null;
  voicePanel.value = true;
}
// #endif
onShow(() => {
  // #ifdef MP-WEIXIN
  voice.show();
  if (!session.value && !loginOpen.value) return;
  // #endif
  resume();
});
function hide() {
  // #ifdef MP-WEIXIN
  voicePanel.value = false;
  voice.hide();
  // #endif
  sheet.value = null;
  judgeRolesVisible.value = false;
  selectingBlast.value = false;
  confirmation.value = null;
  pause();
}
onHide(hide);
onUnload(hide);
// #ifdef MP-WEIXIN
onShareAppMessage(() => ({
  title: state.value ? `加入狼人杀房间 ${state.value.roomCode}` : '月夜俱乐部 · 线下狼人杀聚会助手',
  path: '/pages/room/index' + (state.value ? '?room=' + state.value.roomCode : ''),
  imageUrl: '/static/club-night.jpg',
}));
// #endif

function changeLoginMode() {
  changeAuthStage('login');
  emailMode.value = !emailMode.value;
}
function changeAuthStage(stage: typeof authStage.value) {
  authStage.value = stage;
  password.value = '';
  confirmPassword.value = '';
  emailCode.value = '';
  clearNotice();
}
function allowLogin() {
  // #ifdef MP-WEIXIN
  if (!consent.value) {
    error.value = '请先阅读并同意用户服务协议与隐私政策';
    return false;
  }
  // #endif
  return !unavailable.value;
}
async function sendAuthCode() {
  if (!allowLogin() || authStage.value === 'login') return false;
  if (!email.value.trim()) {
    error.value = '请输入邮箱地址';
    return false;
  }
  return requestEmailCode(authStage.value, email.value.trim());
}
async function signIn() {
  if (!allowLogin()) return;
  if (!email.value.trim() || !password.value) { error.value = '请输入邮箱和密码'; return; }
  if (authStage.value !== 'login' && password.value.length < 6) { error.value = '密码至少需要 6 位'; return; }
  if (needsEmailCode.value && !/^\d{6}$/.test(emailCode.value)) { error.value = '请输入 6 位邮箱验证码'; return; }
  if (authStage.value === 'reset') {
    if (password.value !== confirmPassword.value) { error.value = '两次密码不一致'; return; }
    if (await resetPassword(email.value.trim(), emailCode.value, password.value)) {
      const notice = feedback.value;
      changeAuthStage('login');
      feedback.value = notice;
    }
    return;
  }
  if (await authenticate(authStage.value, { email: email.value.trim(), password: password.value, name: name.value, code: emailCode.value })) {
    password.value = '';
    emailCode.value = '';
  }
}
function switchHomeTab(next: 'create' | 'join') {
  if (homeTab.value === next) return;
  clearNotice();
  inviteNotice.value = null;
  homeTab.value = next;
}
function join() {
  if (!validCode.value) {
    inviteNotice.value = { message: '请输入 6 位房间号，或粘贴完整邀请链接', warning: true };
    return;
  }
  // #ifdef MP-WEIXIN
  if (!session.value) { openLogin(); return; }
  // #endif
  if (unavailable.value) return;
  inviteNotice.value = null;
  void enter(validCode.value, joinName.value.trim());
}
function submitRoom(nickname: string, settings: Parameters<typeof createRoom>[1]) {
  // #ifdef MP-WEIXIN
  if (!session.value) { openLogin(); return; }
  // #endif
  void createRoom(nickname, settings);
}
function loadInvite(value: string, emptyMessage: string) {
  const invite = inviteCode(value);
  clearNotice();
  if (invite) code.value = invite;
  inviteNotice.value = { message: invite ? '已填入房间号，确认昵称后进入' : emptyMessage, warning: !invite };
}
function normalizeInvite(event: Event) {
  const value = (event as CustomEvent<{ value: string }>).detail?.value ?? (event.target as HTMLInputElement | null)?.value ?? code.value;
  const normalized = inviteCode(value);
  if (normalized) code.value = normalized;
}
function pasteInvite() {
  // #ifndef H5
  uni.getClipboardData({
    success: ({ data }) => loadInvite(data, '剪贴板里没有有效的房间号'),
    fail: () => { inviteNotice.value = { message: '无法读取剪贴板，请手动输入房间号', warning: true }; },
  });
  // #endif
}
function scan() {
  // #ifndef H5
  uni.scanCode({
    scanType: ['qrCode'],
    success: ({ result }) => loadInvite(result, '二维码中没有有效的房间号'),
    fail: ({ errMsg }) => {
      if (!/cancel/i.test(errMsg)) inviteNotice.value = { message: '扫码未完成，请重试或手动输入房间号', warning: true };
    },
  });
  // #endif
}
function copyInvite() {
  if (state.value) uni.setClipboardData({
    data: state.value.roomCode,
    fail: () => { error.value = '复制失败，可手动输入房间号'; },
  });
}
function seatName(seat: number) {
  const player = state.value?.players.find(item => item.seat === seat);
  return player?.name ? `${player.name}（${seat}号）` : `${seat}号`;
}
function seatLabel(player: Player) {
  if (state.value?.gameOver) return player.roleName;
  if (judgeRolesVisible.value) return state.value?.judge?.players?.[player.seat - 1]?.roleName;
  if (!player.name) return '';
  if (lobby.value && player.connected) return player.seat === me.value?.seat ? '我的座位' : '已入座';
  if (!player.connected) return '离线';
  return seatStatus.value.get(player.seat)?.label || (player.alive ? '在线' : '出局');
}
const myVote = computed(() => {
  if (!voted.value || !priv.value) return '';
  const seat = exile.value ? priv.value.myVote : priv.value.sheriffMyVote;
  return seat ? '已投给 ' + seatName(seat) : '已弃票';
});
const stageLabel = computed(() => {
  if (error.value) return '提示';
  if (status.value !== 'online') return '连接';
  if (lobby.value) return '入座';
  if (busy.value) return '提交中';
  if (selectingBlast.value) return '自爆';
  if (state.value?.gameOver) return '结算';
  return myVote.value ? '已投票' : '行动';
});
const stageMessage = computed(() => {
  if (error.value) return error.value;
  if (status.value !== 'online') return '正在同步房间状态，恢复后可以继续';
  if (lobby.value) {
    if (me.value?.isJudge) return '法官无需入座';
    if (pendingAction.value === 'startGame') return '正在发放身份牌';
    return me.value?.seat ? `已入座 · ${me.value.seat} 号，可点击空位换座` : '点击空位入座';
  }
  if (selectingBlast.value) return actionHeading.value;
  if (state.value?.gameOver) return '';
  if (myVote.value) return myVote.value;
  if (state.value?.phaseState.speakerSeat) return actionHeading.value;
  if (feedback.value && feedback.value !== '已提交') return feedback.value;
  return actionHeading.value;
});
function confirm(title: string, content: string, event: string, payload: object, label?: string) {
  const room = state.value;
  if (!room || unavailable.value || confirmation.value) return;
  sheet.value = null;
  confirmation.value = { title, content, event, payload, label, phaseId: room.phaseId, gameId: room.gameId };
}
function acceptConfirmation() {
  const choice = confirmation.value;
  if (!choice || unavailable.value) return;
  confirmation.value = null;
  if (choice.phaseId !== state.value?.phaseId || choice.gameId !== state.value?.gameId) {
    error.value = '阶段已变化，请查看当前状态';
    return;
  }
  void action(choice.event, choice.payload, choice.label, choice.phaseId);
}
function vote(target: number) {
  confirm('确认投票', target ? `投给 ${seatName(target)}？提交后不可修改。` : '确定弃票？提交后不可修改。',
    exile.value ? 'exileVote' : 'sheriffVote', { target }, target ? '投票已提交' : '已弃票');
}
function leaveRoom() {
  confirm('退出房间', '退出后需要房间号重新加入。', 'leaveRoom', {}, '已退出房间');
}
function beginBlast() {
  if (!priv.value?.canBlast) return;
  sheet.value = null;
  if (priv.value.blastTakesVictim) selectingBlast.value = true;
  else confirm('确认自爆', '你将公开身份并出局，当天立即进入夜晚。', 'blast', {});
}
function canTap(player: Player) {
  const room = state.value;
  if (!room || room.gameOver) return false;
  const { me, private: info, phase, phaseState } = room;
  if (lobby.value) return !me.isJudge && player.name === null;
  if (!player.name || !player.alive) return false;
  const other = player.seat !== me.seat;
  if (selectingBlast.value) return info.canBlast && info.blastTakesVictim && other;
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
function tapSeat(target: number) {
  const player = state.value?.players.find(item => item.seat === target);
  if (unavailable.value || confirmation.value || !player || !canTap(player)) return;
  if (lobby.value) {
    sittingSeat.value = target;
    void action('sit', { seat: target }, `已入座 · ${target}号`).finally(() => { sittingSeat.value = null; });
    return;
  }
  if (selectingBlast.value) {
    confirm('确认自爆', `公开身份并带走 ${seatName(target)}？当天将立即进入夜晚。`, 'blast', { target });
    return;
  }
  if (canVote.value) return vote(target);
  switch (phase.value) {
    case 'dayTalk': return void action('setSpeaker', { seat: target });
    case 'sheriffHandoff': return confirm('移交警徽', `把警徽交给 ${seatName(target)}？`, 'handoff', { mode: 'pass', target });
    case 'hunterShoot': return confirm('确认开枪', `对 ${seatName(target)} 开枪？`, 'shoot', { target });
    case 'nightWitch': return confirm('确认用毒', `对 ${seatName(target)} 使用毒药？提交后不可撤销。`, 'nightAction', { type: 'witchAct', kind: 'poison', target });
    case 'nightWolves': return confirm('确认狼队投票', `选择 ${seatName(target)}？`, 'nightAction', { type: 'wolfKill', target });
    case 'nightGuard': return void action('nightAction', { type: 'guardProtect', target }, '已守护 ' + seatName(target));
    case 'nightSeer': return void action('nightAction', { type: 'seerCheck', target }, '已查验 ' + seatName(target));
  }
}
</script>

<template>
  <view class="screen" :class="{ 'auth-screen': !session && (loginOpen || !guestRoom), 'login-screen': !session && loginOpen, 'guest-screen': !session && !loginOpen && !guestRoom, 'room-screen': state, 'full-table': state && state.players.length > 12, night, victory: state?.gameOver }">
    <view class="top-line">
      <view v-if="session" class="brand"><image class="club-mark" src="/static/club-mark.jpg" mode="aspectFit" aria-hidden="true" /><text>月夜俱乐部</text></view>
      <view class="top-controls">
        <!-- #ifdef MP-WEIXIN -->
        <button v-if="!state" class="voice-link" @tap="showVoice">语音设置</button>
        <!-- #endif -->
        <button v-if="state" class="room-code" @tap="copyInvite" :aria-label="'复制房间号 ' + state.roomCode">{{ state.roomCode }}<text class="copy-mark" aria-hidden="true">⧉</text></button>
        <button v-if="(session || loginOpen) && status === 'offline'" class="connection reconnect" hover-class="none" @tap="resume"><view class="connection-dot" /><text>点此重连</text></button>
        <view v-else-if="session || loginOpen" class="connection" :class="{ online: status === 'online' }"><view class="connection-dot" /><text>{{ connectionLabel }}</text></view>
      </view>
    </view>

    <template v-if="!session">
      <!-- #ifdef MP-WEIXIN -->
      <GuestLobby v-if="!loginOpen && !guestRoom" :invite="validCode" @login="openLogin" @room="openGuestRoom" @policy="openPolicy" />
      <!-- #endif -->
      <view v-if="loginOpen" class="login-layout" :class="{ 'email-layout': emailMode }">
      <view class="hero">
        <image class="hero-art" src="/static/club-night.jpg" mode="aspectFill" />
        <view class="hero-shade" />
        <view class="hero-copy"><text class="hero-title">月夜俱乐部</text><text class="hero-caption">狼人杀 · 聚会助手</text></view>
      </view>
      <view class="panel auth-panel">
        <text class="form-title">{{ !emailMode ? '登录狼人杀' : authStage === 'register' ? '注册账号' : authStage === 'reset' ? '找回密码' : '邮箱登录' }}</text>
        <!-- #ifdef MP-WEIXIN -->
        <text v-if="authStage !== 'reset'" class="subtle">登录后可创建或加入房间。已设置的游戏昵称会保留。</text>
        <!-- #endif -->
        <view v-if="feedback || error" aria-live="polite" class="notice" :class="{ warning: error }">{{ error || feedback }}</view>
        <!-- #ifdef MP-WEIXIN -->
        <template v-if="!emailMode">
          <button class="primary wechat-login" :disabled="unavailable" @tap="signInWeChat">{{ busy ? '正在登录…' : '微信快速登录' }}</button>
          <button class="quiet auth-switch" :disabled="busy" @tap="changeLoginMode">使用邮箱登录</button>
        </template>
        <!-- #endif -->
        <template v-if="emailMode">
          <view class="field-group">
            <text class="field-label">邮箱地址</text>
            <input v-model="email" class="field" type="text" aria-label="邮箱地址" maxlength="254" placeholder="you@example.com" />
          </view>
          <EmailCodeField v-if="needsEmailCode" :key="authStage" :purpose="authStage" :email="email" v-model="emailCode" :disabled="unavailable"
            :sending="pendingAction === 'requestEmailCode'" :request="sendAuthCode" />
          <view class="field-group">
            <text class="field-label">{{ authStage === 'reset' ? '新密码' : '密码' }}</text>
            <input v-model="password" class="field" password :aria-label="authStage === 'reset' ? '新密码' : '密码'"
              maxlength="128" placeholder="至少 6 位" :confirm-type="authStage === 'reset' ? 'next' : 'go'" @confirm="authStage !== 'reset' && signIn()" />
          </view>
          <view v-if="authStage === 'reset'" class="field-group">
            <text class="field-label">确认新密码</text>
            <input v-model="confirmPassword" class="field" password aria-label="确认新密码" maxlength="128" placeholder="再输入一次新密码" confirm-type="go" @confirm="signIn" />
          </view>
          <view v-if="authStage === 'register'" class="field-group">
            <text class="field-label">昵称（可选）</text>
            <input v-model="name" class="field" placeholder="留空将自动生成昵称" maxlength="12" @confirm="signIn" />
          </view>
          <button class="primary" :disabled="unavailable" @tap="signIn">{{ busy && pendingAction !== 'requestEmailCode' ? '正在提交…' : authStage === 'register' ? '创建账号' : authStage === 'reset' ? '重置密码' : '登录' }}</button>
          <view class="auth-options">
            <button class="quiet" :disabled="busy" @tap="changeAuthStage(authStage === 'login' ? 'register' : 'login')">{{ authStage === 'login' ? '注册账号' : '返回登录' }}</button>
            <button v-if="authStage === 'login' && emailVerification" class="quiet" :disabled="busy" @tap="changeAuthStage('reset')">忘记密码</button>
            <!-- #ifdef MP-WEIXIN -->
            <button class="quiet" :disabled="busy" @tap="changeLoginMode">返回微信登录</button>
            <!-- #endif -->
          </view>
        </template>
        <!-- #ifdef MP-WEIXIN -->
        <button class="quiet auth-switch guest-return" :disabled="busy" @tap="closeLogin">{{ guestRoom ? '返回房间设置' : '返回游客体验' }}</button>
        <!-- #endif -->
      </view>
      <!-- #ifdef MP-WEIXIN -->
        <view class="consent-row">
          <checkbox-group @change="consent = $event.detail.value.includes('accepted')">
            <label class="consent-choice"><checkbox value="accepted" :checked="consent" color="#96723d" />我已阅读并同意</label>
          </checkbox-group>
          <button class="policy-link" @tap="openPolicy('terms')">用户服务协议</button>
          <button class="policy-link" @tap="openPolicy('privacy')">隐私政策</button>
        </view>
      <!-- #endif -->
      </view>
    </template>

    <!-- #ifdef MP-WEIXIN -->
    <LoginProfile v-if="loginProfileOpen && session" :key="session.gameId" :account="session"
      :busy="busy" :disabled="unavailable" :error="error" :save="updateProfile"
      @done="finishLoginProfile" @clear-notice="clearNotice" />
    <!-- #endif -->

    <template v-if="!state">
      <AccountSettings v-if="accountOpen && session" :account="session" :disabled="unavailable" :busy="busy"
        :error="error" :feedback="feedback" :update="updateProfile" :set-avatar="setAvatar" :link="linkEmail"
        :email-verification="emailVerification" :password-change="passwordChange" :email-account-settings="emailAccountSettings" :change-email="changeEmail" :request-code="requestEmailCode"
        :verify="verifyEmail" :change-password="changePassword" :sending-code="pendingAction === 'requestEmailCode'"
        @close="toggleAccount(false)" @clear-notice="clearNotice" @logout="logout" @delete="confirmDeletion" @policy="openPolicy" />

      <view v-if="session || guestRoom" v-show="homeVisible && !accountOpen" class="home-main">
        <view class="room-title home-title">
          <image class="home-art" src="/static/club-night.jpg" mode="aspectFill" />
          <view class="home-scrim" />
          <view class="home-copy">
            <text class="heading">游戏房间</text>
            <text class="subtle account">{{ session?.name || '游客 · 登录后可联机' }}</text>
          </view>
          <button v-if="session" class="secondary compact account-entry" :disabled="busy" @tap="toggleAccount(true)">账号设置 <text aria-hidden="true">›</text></button>
          <button v-else class="secondary compact account-entry" @tap="guestRoom = false">返回首页</button>
        </view>
        <view class="tabs">
          <button :class="{ active: homeTab === 'create' }" :aria-pressed="homeTab === 'create'" :disabled="busy" @tap="switchHomeTab('create')">创建房间</button>
          <button :class="{ active: homeTab === 'join' }" :aria-pressed="homeTab === 'join'" :disabled="busy" @tap="switchHomeTab('join')">加入房间</button>
        </view>
        <view v-if="!accountOpen && (feedback || error)" aria-live="polite" class="notice home-notice" :class="{ warning: error }">{{ error || feedback }}</view>
        <RoomSetup v-show="homeTab === 'create'" :account-name="session?.name || ''" :disabled="!!session && unavailable" :guest="!session" :busy="busy" @create="submitRoom" />
        <view v-if="homeTab === 'join'" class="panel stack join-panel">
          <view class="field-group join-code">
            <text class="field-label">房间号</text>
            <input v-model="code" class="field code-field" aria-label="房间号" placeholder="输入 6 位房间号" maxlength="240" confirm-type="go" @confirm="join" @input="inviteNotice = null" @blur="normalizeInvite" />
            <text v-if="inviteNotice" class="invite-notice" :class="{ warning: inviteNotice.warning }" aria-live="polite">{{ inviteNotice.message }}</text>
          </view>
          <view class="field-group">
            <text class="field-label">本局昵称</text>
            <input v-model="joinName" class="field" aria-label="本局昵称" placeholder="默认使用账号昵称" maxlength="12" />
          </view>
          <button class="primary" :disabled="(!!session && unavailable) || !validCode" @tap="join">{{ !session ? '登录后加入' : busy ? '正在加入…' : '进入房间' }}</button>
          <!-- #ifndef H5 -->
          <view v-if="session" class="rail-row join-tools">
            <button class="secondary" :disabled="busy" @tap="pasteInvite">粘贴房间号</button>
            <button class="secondary" :disabled="busy" @tap="scan">扫一扫</button>
          </view>
          <!-- #endif -->
        </view>
        <!-- #ifdef MP-WEIXIN -->
        <view class="home-version"><MiniProgramVersion /></view>
        <!-- #endif -->
      </view>
    </template>

    <template v-else>
      <view class="room-title room-masthead" :class="{ 'lobby-masthead': lobby }">
        <image class="masthead-art" :src="lobby || night ? '/static/club-night.jpg' : '/static/club-dawn.jpg'" mode="aspectFill" />
        <view class="masthead-shade" />
        <view class="title-text masthead-copy">
          <text class="subtle room-context">{{ lobby ? (state.settings.judgeMode ? '法官模式' : '自动模式') : state.day ? '第 ' + state.day + ' 天' : '本局对战' }}</text>
          <text class="heading">{{ title }}</text>
        </view>
        <button v-if="lobby" class="secondary compact masthead-control" @tap="sheet = 'more'">房间详情</button>
        <button v-else class="secondary compact masthead-control history-btn" @tap="sheet = 'records'">{{ state.gameOver ? '票型与复盘' : '投票记录' }}</button>
      </view>

      <view v-if="identity && status === 'online'" class="identity-strip">
        <image class="identity-art" :src="'/static/roles/' + me?.role + '.jpg'" mode="aspectFill" />
        <view class="identity-copy"><text class="identity-name">{{ me?.roleName }}</text><text class="identity-description">{{ me?.roleDesc }}</text></view>
      </view>

      <view v-if="stageMessage" class="stage-status" :class="{ warning: error, submitted: !lobby && (myVote || feedback) }" aria-live="polite">
        <text class="stage-tag">{{ stageLabel }}</text>
        <view class="status-content">
          <text class="stage-text">{{ stageMessage }}</text>
          <view v-if="!lobby && !state.gameOver && state.activity.total > 0" class="activity-progress">
            <view class="activity-track"><view class="progress-fill" :style="{ width: activityProgress + '%' }" /></view>
            <text class="stage-progress">{{ state.activity.completed }}/{{ state.activity.total }} 已完成</text>
          </view>
          <text v-if="phase === 'nightWolves' && me?.isWolf && priv?.wolfConfirmed" class="stage-progress">{{ priv.wolfRevote ? '上一轮未过半，请重新选择' : '狼队已选择 ' + priv.wolfConfirmed }}</text>
          <text v-if="priv?.seerResult && status === 'online'" class="stage-progress">本夜查验 · {{ seatName(priv.seerResult.seat) }} · {{ priv.seerResult.camp === 'wolf' ? '狼人' : '好人' }}</text>
        </view>
      </view>

      <view class="board-panel">
        <view class="board-title">
          <text class="board-heading">{{ lobby ? '选择你的座位' : state.gameOver ? '胜负与身份' : '对局座位图' }}</text>
          <button v-if="state.gameOver" class="board-count roster-trigger" @tap="sheet = 'roster'">完整名单 ›</button>
          <text v-else-if="lobby || me?.isJudge || me?.seat" class="board-count">{{ lobby ? seated + '/' + state.players.length : me?.isJudge ? '法官' : me?.seat ? '你 · ' + me.seat + ' 号' : '' }}</text>
        </view>
        <view v-if="lobby" class="progress"><view class="progress-fill" :style="{ width: seated / state.players.length * 100 + '%' }" /></view>
        <SeatTable :seats="seatTiles" :night="night" :lobby="lobby" :finished="!!state.gameOver" :sitting-seat="sittingSeat" :locked="unavailable || !!confirmation" @choose="tapSeat" />
        <view v-if="lobby && state.waiting.length" class="waiting">待入座 · {{ state.waiting.map(player => player.name).join('、') }}</view>
      </view>


      <view v-if="lobby" class="action-rail">
        <button v-if="me?.isHost || me?.isJudge" class="primary" :disabled="unavailable || !state.canStart.ok"
          @tap="action('startGame', {}, '游戏已开始')">{{ pendingAction === 'startGame' ? '正在开局…' : state.canStart.ok ? '开始游戏' : state.canStart.error || '等待玩家入座' }}</button>
        <view class="rail-row">
          <!-- #ifdef MP-WEIXIN -->
          <button class="secondary" open-type="share">邀请好友</button>
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <button class="secondary" @tap="copyInvite">复制房间号</button>
          <!-- #endif -->
          <button v-if="me?.seat" class="secondary" :disabled="unavailable"
            :aria-busy="pendingAction === 'standUp'" @tap="action('standUp', {}, '已离开座位')">离开座位</button>
        </view>
      </view>

      <view v-else class="action-rail">
        <button v-if="selectingBlast" class="secondary" @tap="selectingBlast = false">取消选择自爆目标</button>
        <button v-if="!selectingBlast && canVote && !voted" class="secondary" :disabled="unavailable" @tap="vote(0)">弃票</button>
        <button v-if="phase === 'roleReveal' && !me?.isJudge" class="primary" :disabled="unavailable || priv?.roleReady"
          @tap="action('confirmRole', {}, '身份已确认')">{{ priv?.roleReady ? '已确认身份 ✓' : busy ? '正在确认…' : '我已记住身份' }}</button>
        <view v-if="priv?.canDeclare" class="rail-row">
          <button v-if="phase === 'sheriffDeclare' && !priv.onPodium" class="primary" :disabled="unavailable" @tap="action('declare', { onPodium: true }, '已上警')">上警</button>
          <button v-if="priv.onPodium || (phase === 'sheriffDeclare' && !priv.withdrawn)" class="secondary" :disabled="unavailable" @tap="action('declare', { onPodium: false }, priv.onPodium ? '已退水' : '已选择不上警')">{{ priv.onPodium ? '退水' : '不上警' }}</button>
        </view>
        <view v-if="canHeal || priv?.canEndPhase" class="rail-row">
          <button v-if="canHeal" class="secondary" :disabled="unavailable" @tap="confirm('确认使用解药', '救下 ' + seatName(priv?.witch?.killTarget || 0) + '？本夜将无法再用毒。', 'nightAction', { type: 'witchAct', kind: 'heal', target: priv?.witch?.killTarget }, '已使用解药')">使用解药</button>
          <button v-if="priv?.canEndPhase" class="primary" :disabled="unavailable"
            @tap="phase === 'dayTalk' && state.phaseState.speakerSeat ? confirm('开始放逐投票', '还有玩家在发言，确定进入投票？', 'endPhase', {}) : action('endPhase')">
            {{ phase === 'dayTalk' ? '进入放逐投票' : phase === 'nightWitch' ? '本夜不用药' : '结束本阶段' }}
          </button>
        </view>
        <button v-if="priv?.canShoot" class="secondary" :disabled="unavailable" @tap="confirm('放弃开枪', '确定放弃开枪？', 'shoot', { target: 0 })">放弃开枪</button>
        <button v-if="phase === 'sheriffHandoff' && me?.seat === state.phaseState.seat" class="secondary" :disabled="unavailable" @tap="confirm('撕毁警徽', '撕毁后无人继承警徽。', 'handoff', { mode: 'tear' })">撕毁警徽</button>
        <button v-if="priv?.canEndSpeech" class="primary" :disabled="unavailable" @tap="action('finishSpeech', {}, '发言已结束')">结束我的发言</button>
        <button v-if="me?.isJudge && !state.gameOver" class="primary" :disabled="unavailable"
          @tap="confirm('推进阶段', '确认本阶段操作已完成？', 'judge', { cmd: 'advance' })">确认并进入下一阶段</button>
        <button v-if="state.gameOver && me?.isHost" class="primary" :disabled="unavailable" @tap="action('restart', {}, '已回到大厅')">再来一局</button>
        <view class="rail-row utility-row">
          <button v-if="me?.roleName && !state.gameOver && !identity" class="secondary" :disabled="unavailable"
            @tap="sheet = 'role'">我的身份</button>
          <button class="secondary" @tap="sheet = 'news'">对局播报</button>
          <button v-if="state.gameOver" class="secondary" :disabled="unavailable" @tap="leaveRoom">退出房间</button>
          <button v-else-if="me?.isJudge || priv?.canBlast || canRecover || state.canClaimHost" class="secondary" @tap="sheet = 'more'">更多</button>
        </view>
      </view>

      <RoomSheet v-if="confirmation" :title="confirmation.title" compact @close="confirmation = null">
        <view class="confirm-content">
          <text>{{ confirmation.content }}</text>
          <view class="rail-row">
            <button class="secondary" @tap="confirmation = null">取消</button>
            <button class="primary" :class="{ 'destructive-confirm': destructiveActions.has(confirmation.title) }"
              :disabled="unavailable" @tap="acceptConfirmation">{{ confirmButtons[confirmation.title] || '确认' }}</button>
          </view>
        </view>
      </RoomSheet>
      <RoomSheet v-else-if="sheet === 'records'" :title="state.gameOver ? '本局票型与复盘' : '投票记录'" :compact="!state.voteHistory.length && !state.replay?.length" @close="sheet = null">
        <RoomRecords :room="state" />
      </RoomSheet>
      <RoomSheet v-else-if="sheet === 'news'" title="对局播报" :compact="news.length <= 3" @close="sheet = null">
        <!-- #ifdef MP-WEIXIN -->
        <button class="secondary voice-entry" @tap="showVoice">语音设置 · {{ voice.enabled.value ? '已开启' : '已关闭' }}</button>
        <!-- #endif -->
        <view v-if="!news.length" class="sheet-line">本局暂无播报。</view>
        <view v-for="(item, index) in news" :key="item.id || index" class="sheet-line"><text>{{ item.text }}</text></view>
      </RoomSheet>
      <RoomSheet v-else-if="sheet === 'role' && status === 'online' && me?.roleName" title="我的身份" compact @close="sheet = null">
        <view class="role-card">
          <image class="peek-art" :src="'/static/roles/' + me.role + '.jpg'" mode="aspectFill" />
          <view class="identity-copy">
            <text class="identity-name">{{ me.roleName }}</text>
            <text class="identity-description">{{ me.roleDesc }}</text>
            <text v-if="me.wolfTeammates.length" class="identity-description">队友 · {{ me.wolfTeammates.map(seatName).join('、') }}</text>
          </view>
        </view>
      </RoomSheet>
      <RoomSheet v-else-if="sheet === 'roster' && state.gameOver" title="本局身份名单" @close="sheet = null">
        <view v-for="player in resultPlayers" :key="player.seat" class="roster-row">
          <image v-if="player.role" class="roster-art" :src="'/static/roles/' + player.role + '.jpg'" mode="aspectFill" />
          <view class="roster-info"><text class="roster-name">{{ player.name }}</text><text class="subtle">{{ player.seat }} 号{{ player.seat === me?.seat ? ' · 你' : '' }}</text></view>
          <text class="roster-role">{{ player.roleName }}</text>
        </view>
      </RoomSheet>
      <RoomSheet v-else-if="sheet === 'more'" :title="lobby ? '房间详情' : '更多操作'" compact @close="sheet = null">
        <view class="stack">
          <template v-if="lobby">
            <view class="sheet-line">房主 · {{ state.host?.name || '等待连接' }}</view>
            <view v-if="boardSummary" class="sheet-line">{{ state.settings.playerCount }} 人 · {{ state.settings.judgeMode ? '法官模式' : '自动模式' }} · {{ boardSummary.wolves }} 狼 {{ boardSummary.gods }} 神 {{ boardSummary.villagers }} 民</view>
            <!-- #ifdef MP-WEIXIN -->
            <button class="secondary" @tap="showVoice">语音设置</button>
            <!-- #endif -->
            <button class="secondary" @tap="copyInvite">复制房间号 {{ state.roomCode }}</button>
            <button class="secondary" :disabled="unavailable" @tap="sheet = null; leaveRoom()">退出房间</button>
          </template>
          <view v-if="offlinePlayers.length" class="sheet-line">离线 · {{ offlinePlayers.map(player => player.name).join('、') }}</view>
          <button v-if="state.canClaimHost" class="secondary" :disabled="unavailable"
            @tap="confirm('接任房主', '接任后由你负责开始游戏和推进公开阶段。', 'claimHost', {}, '已接任房主')">接任离线房主</button>
          <button v-if="canRecover" class="secondary" :disabled="unavailable"
            @tap="confirm('处理离线操作', '离线满 60 秒且尚未操作的成员将按本阶段默认规则处理。', 'recoverOffline', {}, '离线操作已处理')">处理本阶段离线操作</button>
          <button v-if="me?.isJudge && !lobby" class="secondary" @tap="judgeRolesVisible = !judgeRolesVisible; sheet = null">{{ judgeRolesVisible ? '收起全员身份' : '查看全员身份' }}</button>
          <button v-if="priv?.canBlast && !lobby" class="secondary danger" :disabled="unavailable" @tap="beginBlast">狼人自爆</button>
        </view>
      </RoomSheet>
    </template>
    <!-- #ifdef MP-WEIXIN -->
    <RoomSheet v-if="voicePanel" title="语音播报" compact @close="voicePanel = false">
      <view class="voice-settings">
        <view class="voice-option">
          <text>自动播报</text>
          <switch :checked="voice.enabled.value" color="#b59958" aria-label="自动播报"
            @change="changeVoice" />
        </view>
        <text class="subtle">本机担任房主或法官时，朗读新收到的阶段、投票与结果提示。</text>
        <button class="primary" :disabled="voice.testing.value" @tap="voice.test">
          {{ voice.testing.value ? '正在试听…' : '测试语音' }}
        </button>
        <text v-if="voice.message.value" class="subtle" aria-live="polite">{{ voice.message.value }}</text>
      </view>
    </RoomSheet>
    <!-- #endif -->
  </view>
</template>

<style scoped>
.screen { box-sizing: border-box; max-width: 540px; min-height: 100vh; min-height: 100dvh; margin: 0 auto; padding: 8px var(--ww-space-4) 14px; padding-bottom: calc(14px + env(safe-area-inset-bottom)); }
/* #ifdef H5 */
.screen { min-height: calc(100vh - var(--window-top, 44px)); min-height: calc(100dvh - var(--window-top, 44px)); }
/* #endif */
.top-line, .top-controls, .brand, .connection, .room-title, .board-title { display: flex; align-items: center; }
.top-line { min-height: 40px; justify-content: space-between; gap: 8px; border-bottom: 1px solid var(--ww-divider); }
.brand { gap: 7px; color: var(--ww-ink); font-size: 14px; font-weight: 650; white-space: nowrap; }
.club-mark { width: 30px; height: 30px; flex: none; border-radius: 8px; }
.top-controls { gap: 7px; }
.connection { gap: 4px; color: var(--ww-accent); font-size: 11px; white-space: nowrap; }
.connection.online { color: var(--ww-good); }
.reconnect { margin: 0; padding: 0 7px; min-height: 32px; line-height: 30px; background: #362c21; border: 1px solid var(--ww-line); border-radius: 8px; }
.connection-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.copy-mark { margin-left: 4px; color: #bfa877; }
.voice-link { margin: 0; min-height: 34px; padding: 0 8px; border: 1px solid var(--ww-line); border-radius: 8px; color: var(--ww-ink); background: var(--ww-surface); font-size: 12px; line-height: 32px; white-space: nowrap; }
.voice-entry { margin-bottom: 6px; }
.voice-settings { display: grid; gap: 10px; padding: 4px 0; }
.voice-option { display: flex; align-items: center; justify-content: space-between; min-height: 44px; font-size: 14px; }
.voice-settings .subtle { line-height: 1.5; }
.room-code { margin: 0; padding: 0 7px; border: 1px solid var(--ww-line); border-radius: 7px; color: #e1ca97; background: #25342b; font-size: 11px; min-height: 32px; line-height: 30px; letter-spacing: 1px; }
.stack, .field-group, .title-text, .identity-copy { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.room-title { justify-content: space-between; gap: 8px; min-height: 54px; margin: 8px 0 6px; }
.room-masthead { position: relative; overflow: hidden; isolation: isolate; border-radius: 13px; border: 1px solid var(--ww-line); padding: 0 12px; }
.masthead-art, .masthead-shade { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.masthead-shade { background: linear-gradient(90deg, #0c1d17f7 5%, #10231bd9 47%, #16251a6e 100%); }
.masthead-copy, .masthead-control { position: relative; }
.secondary.masthead-control { background: #1c2d24e8; }
.title-text { gap: 2px; }
.heading { display: block; font-size: 23px; line-height: 1.12; font-weight: 750; color: var(--ww-ink); letter-spacing: .03em; }
.home-title { position: relative; overflow: hidden; min-height: 87px; padding: 0 13px; margin: 10px 0; border: 1px solid var(--ww-line); border-radius: var(--ww-radius); background: var(--ww-raised); }
.home-title .heading { font-size: 27px; }
.home-art, .home-scrim { position: absolute; inset: 0; width: 100%; height: 100%; }
.home-scrim { background: linear-gradient(90deg, #0b1814f0, #0c1916bf 58%, #0c181b88); }
.account-entry, .home-copy { position: relative; }
.room-context { margin-bottom: 2px; }
.subtle { color: var(--ww-muted); font-size: 12px; }
.account { display: block; margin-top: 5px; overflow-wrap: anywhere; }
.home-copy { min-width: 0; }
/* #ifdef MP-WEIXIN */
.home-version { margin-top: var(--ww-space-3); text-align: center; }
/* #endif */
.account-entry { flex: none; }
.auth-screen { position: relative; }
.login-screen, .login-layout { display: flex; flex-direction: column; }
.login-layout { flex: 1; }
.login-layout .auth-panel { margin-bottom: 12px; }
.consent-row { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 0 9px; margin-top: auto; border-top: 1px solid var(--ww-divider); padding: 4px 0; }
.email-layout .hero { height: 96px; }
.email-layout .hero-copy { bottom: 10px; }
.consent-choice { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #d7decd; min-height: 44px; }
.policy-link { margin: 0; padding: 0 2px; background: transparent; color: #ebcb8a; font-size: 13px; line-height: 44px; text-decoration: underline; }
.policy-link::after { border: 0; }
.guest-screen .top-line { top: 20px; right: 28px; }
.auth-screen .top-line { position: absolute; top: 26px; right: 29px; min-height: 30px; border: 0; z-index: 1; }
.auth-screen .connection { padding: 3px 6px; border-radius: 7px; background: #101d18d9; }
.hero { position: relative; overflow: hidden; margin: 12px 0; height: 148px; border: 1px solid var(--ww-line); border-radius: var(--ww-radius-lg); background: var(--ww-raised); }
.hero-art, .hero-shade { position: absolute; inset: 0; width: 100%; height: 100%; }
.hero-shade { background: linear-gradient(90deg, #081712e8, #0c181b44 84%); }
.hero-copy { position: absolute; left: 16px; bottom: 19px; display: flex; flex-direction: column; gap: 4px; }
.hero-title { color: var(--ww-ink); font-size: 29px; font-weight: 750; line-height: 1.2; }
.hero-caption { color: var(--ww-muted); font-size: 13px; line-height: 1.5; }
.panel { padding: var(--ww-space-4); border: 1px solid var(--ww-divider); border-radius: var(--ww-radius); background: var(--ww-surface); }
.auth-panel, .join-panel { display: flex; flex-direction: column; gap: 10px; }
.form-title { color: var(--ww-ink); font-size: 17px; font-weight: 650; }
.field-label { color: var(--ww-muted); font-size: 12px; }
.field { border: 1px solid var(--ww-input-line); border-radius: 8px; background: var(--ww-field); color: var(--ww-ink); padding: 0 12px; height: 43px; font-size: 15px; }
.field:focus { border-color: var(--ww-accent); }
.code-field { letter-spacing: .14em; text-transform: uppercase; }
.primary, .secondary { width: 100%; margin: 0; min-height: 40px; line-height: 38px; border-radius: var(--ww-radius-sm); font-weight: 650; font-size: 13px; }
.primary { border: 1px solid transparent; background: var(--ww-accent); color: var(--ww-on-accent); }
.secondary { background: var(--ww-raised); color: var(--ww-ink); border: 1px solid var(--ww-line); }
.primary[disabled], .secondary[disabled] { border-color: var(--ww-divider); background: var(--ww-surface); color: var(--ww-quiet); }
.quiet { margin: 0; background: transparent; color: #d3b77f; font-size: 12px; padding: 0 7px; white-space: nowrap; }
.quiet[disabled] { background: transparent; color: #a1a691; }
.account-entry.secondary { min-height: 44px; line-height: 42px; padding: 0 11px; }
.account-entry text { margin-left: 3px; color: #d8bd82; }
.join-code .field { font-weight: 700; font-size: 17px; }
.auth-switch { margin: 0 auto; min-height: 44px; line-height: 44px; }
.auth-options { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px 18px; }
.auth-options .quiet { min-height: 44px; line-height: 44px; }
.guest-return { color: #bdc8b8; }
.wechat-login { min-height: 48px; line-height: 46px; font-size: 15px; }
.secondary.compact { width: auto; min-height: 36px; line-height: 34px; padding: 0 9px; white-space: nowrap; }
.tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; padding: 3px; margin-bottom: 10px; background: var(--ww-field); border: 1px solid var(--ww-divider); border-radius: 10px; }
.tabs button { margin: 0; border-radius: 7px; line-height: 34px; background: transparent; color: #b9c2b2; font-size: 13px; }
.tabs button.active { background: var(--ww-active); color: #f4dda9; }
.notice { padding: 8px 10px; background: #233b2e; border: 1px solid #4b6853; color: #d0e3ce; border-radius: 8px; font-size: 12px; }
.home-notice { margin-bottom: 8px; }
.invite-notice { color: #b9d6c2; font-size: 12px; line-height: 1.4; }
.invite-notice.warning { color: #f0cb9c; }
.notice.warning, .stage-status.warning { color: #fff0cb; background: #37291d; border-color: #8a6a45; }
.board-panel { padding: 8px 9px 9px; border: 1px solid var(--ww-divider); border-radius: var(--ww-radius-lg); background: var(--ww-surface); box-shadow: var(--ww-shadow); }
.board-title { min-height: 23px; justify-content: space-between; gap: 6px; margin: 0 1px 6px; }
.board-heading { font-size: 13px; font-weight: 700; color: var(--ww-ink); }
.board-count { padding: 2px 7px; background: #2a3b30; border: 1px solid #aa935747; border-radius: 10px; color: #ded0a9; font-size: 10px; }
.progress { height: 3px; margin: 1px 2px 7px; background: #263429; border-radius: 3px; overflow: hidden; }
.progress-fill { height: 100%; min-width: 0; border-radius: 3px; background: #d4b578; transition: width .22s ease; }
.waiting { height: 14px; line-height: 14px; font-size: 10px; color: #c2b78f; margin: 6px 2px 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.identity-strip { display: flex; gap: 8px; min-height: 45px; align-items: center; margin-bottom: 6px; padding: 4px 7px; border: 1px solid #ac925662; border-radius: 10px; background: #253229; }
.identity-art { width: 42px; height: 42px; flex: none; border-radius: 6px; }
.identity-copy { gap: 1px; }
.identity-name { color: #f0ddb0; font-size: 14px; font-weight: 750; }
.identity-description { color: var(--ww-muted); font-size: 11px; line-height: 1.37; }
.stage-status { box-sizing: border-box; display: flex; align-items: flex-start; gap: 7px; padding: 7px 9px; margin: 7px 0; background: var(--ww-surface); border: 1px solid var(--ww-divider); color: #dce3cb; border-radius: var(--ww-radius-sm); }
.stage-status.submitted { border-color: #75af8399; background: #1d3428; }
.stage-status.submitted .stage-tag { color: #c1ebcd; background: #466e5154; }
.stage-tag { flex: none; padding: 0 5px; border-radius: 4px; background: #c6a66421; color: #f0d494; font-size: 10px; line-height: 17px; }
.status-content { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.stage-text { overflow-wrap: anywhere; font-size: 12px; line-height: 18px; }
.stage-progress { color: #b4ceba; font-size: 10px; line-height: 1.3; }
.activity-progress { display: flex; align-items: center; gap: 8px; padding-top: 3px; }
.activity-track { flex: 1; height: 3px; border-radius: 5px; background: #3a493d; overflow: hidden; }
.confirm-content { display: flex; flex-direction: column; gap: 16px; padding: 7px 0 3px; color: #dedbc4; font-size: 14px; line-height: 1.65; }
.action-rail { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.rail-row { display: flex; gap: 7px; }
.rail-row button { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.utility-row .secondary { min-height: 35px; line-height: 33px; font-size: 12px; }
.sheet-line { color: #d7ddcb; font-size: 13px; line-height: 1.5; padding: 8px 1px; border-bottom: 1px solid var(--ww-divider); }
.danger { color: #f5c699; }
.primary.destructive-confirm { background: #8f4836; color: #fff0d5; border-color: #c78062; }
.role-card { display: flex; align-items: center; gap: 14px; padding: 5px 0; }
.peek-art { width: 94px; height: 118px; flex: none; border-radius: 10px; }
.role-card .identity-name { font-size: 18px; }
.role-card .identity-description { font-size: 13px; overflow-wrap: anywhere; }
.roster-trigger { margin: 0; min-height: 36px; line-height: 32px; border-radius: 8px; }
.roster-row { display: flex; align-items: center; gap: 10px; padding: 8px 2px; border-bottom: 1px solid var(--ww-divider); }
.roster-art { width: 36px; height: 42px; flex: none; border-radius: 6px; }
.roster-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
.roster-name { font-size: 14px; font-weight: 650; overflow-wrap: anywhere; }
.roster-role { flex: none; color: var(--ww-accent); font-size: 13px; }
.join-tools .secondary { min-height: 44px; line-height: 42px; }
.victory .heading { color: #f4d78a; }
.night .heading { color: #d7e9db; }
.primary:not([disabled]):active { background: var(--ww-accent-hover); }
.secondary:not([disabled]):active, .voice-link:active, .room-code:active { background: var(--ww-hover); }
.primary.destructive-confirm:not([disabled]):active { background: #9c5342; }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) {
  .primary:not([disabled]):hover { background: var(--ww-accent-hover); }
  .secondary:not([disabled]):hover, .voice-link:hover, .room-code:hover { background: var(--ww-hover); border-color: var(--ww-input-line); }
  .primary.destructive-confirm:not([disabled]):hover { background: #9c5342; }
}
/* #endif */
@media (max-width: 360px) {
  .screen { padding-inline: 12px; }
  .masthead-copy .heading { font-size: 20px; }
}
@media (min-width: 375px) and (min-height: 680px) {
  .screen { padding: 10px 19px 16px; padding-bottom: calc(16px + env(safe-area-inset-bottom)); }
  .top-line { min-height: 43px; }
  .room-masthead { min-height: 76px; border-radius: var(--ww-radius-lg); margin: 11px 0; padding: 0 14px; }
  .room-masthead.lobby-masthead { min-height: 96px; }
  .masthead-copy .heading { font-size: 26px; }
  .lobby-masthead .heading { font-size: 30px; }
  .masthead-copy .room-context { font-size: 12px; }
  .board-panel { padding: 10px; border-radius: var(--ww-radius-lg); }
  .board-title { min-height: 25px; margin-bottom: 7px; }
  .stage-status { padding: 8px 10px; margin: 8px 0; border-radius: 11px; }
  .stage-text { overflow-wrap: anywhere; font-size: 13px; }
  .primary, .secondary { min-height: 44px; line-height: 42px; }
  .utility-row .secondary { min-height: 39px; line-height: 37px; }
}
@media (min-width: 375px) and (min-height: 680px) and (max-height: 820px) {
  .room-screen .room-masthead { margin: 8px 0; }
  .room-screen { padding-top: 7px; }
}
@media (max-height: 820px) {
  .full-table .room-masthead { min-height: 50px; margin: 5px 0; }
  .full-table .lobby-masthead { min-height: 57px; }
  .full-table .masthead-copy .heading { font-size: 22px; }
  .full-table .stage-status { margin: 5px 0; padding: 5px 7px; }
  .full-table .board-panel { padding: 6px 7px 7px; }
  .full-table .board-title { margin-bottom: 4px; }
}
@media (max-height: 680px) {
  .room-screen { padding-top: 3px; }
  .room-screen .top-line { min-height: 34px; }
  .room-screen .room-title { min-height: 48px; margin: 5px 0; }
  .room-screen .heading { font-size: 20px; }
  .room-screen .board-panel { padding: 6px 7px 7px; }
  .room-screen .stage-status { margin: 5px 0; padding: 5px 7px; }
  .room-screen .action-rail { gap: 5px; }
}
@media (prefers-reduced-motion: reduce) { .progress-fill { transition: none; } }
</style>
