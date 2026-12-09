<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Session } from '../protocol';
import { avatarUrl } from '../server';
import PlayerPortrait from './PlayerPortrait.vue';
import EmailCodeField from './EmailCodeField.vue';
import { submittedNickname } from '../nickname';
// #ifdef MP-WEIXIN
import MiniProgramVersion from './MiniProgramVersion.vue';
// #endif

type LinkMode = 'existing' | 'new';
const props = defineProps<{
  account: Session;
  busy: boolean;
  disabled: boolean;
  error: string;
  feedback: string;
  update: (name: string) => Promise<boolean>;
  setAvatar: (path: string | null) => Promise<boolean>;
  link: (mode: LinkMode, email: string, password: string, code?: string) => Promise<boolean>;
  emailVerification: boolean;
  passwordChange: boolean;
  emailAccountSettings: boolean;
  changeEmail: (email: string, currentPassword: string, code: string) => Promise<boolean>;
  sendingCode: boolean;
  requestCode: (purpose: 'link' | 'verify' | 'changeEmail' | 'reset', email?: string) => Promise<boolean>;
  verify: (code: string) => Promise<boolean>;
  changePassword: (currentPassword: string, password: string, code?: string) => Promise<boolean>;
}>();
const emit = defineEmits<{ close: []; logout: []; clearNotice: []; delete: []; policy: [kind: 'privacy' | 'terms'] }>();
const nickname = ref(props.account.name);
const mode = ref<LinkMode | null>(null);
const email = ref('');
const password = ref('');
const confirmPassword = ref('');
const emailCode = ref('');
const security = ref<'verify' | 'password' | 'changeEmail' | 'recover' | null>(null);
const currentPassword = ref('');
const nextPassword = ref('');
const confirmNextPassword = ref('');
const emailConsent = ref(false);
const localError = ref('');
const noticeArea = ref<'profile' | 'link' | 'security'>('profile');
const notice = computed(() => localError.value || props.error || props.feedback);
const action = ref<'name' | 'email' | 'avatar' | 'verify' | 'password' | 'changeEmail' | ''>('');
const preview = ref('');
const changed = computed(() => nickname.value.trim() !== props.account.name);
const mark = computed(() => /^玩家[A-F0-9]{6}$/.test(props.account.name) ? '☾' : Array.from(props.account.name)[0] || '☾');
watch(() => props.account.name, value => { nickname.value = value; });
watch(() => props.account.gameId, () => { preview.value = ''; });

// #ifdef MP-WEIXIN
function chooseAvatar(event: { detail?: { avatarUrl?: string } }) {
  const path = event.detail?.avatarUrl;
  if (!path) return;
  localError.value = '';
  emit('clearNotice');
  preview.value = path;
}
async function saveAvatar(path: string | null) {
  if (props.disabled) return;
  localError.value = '';
  noticeArea.value = 'profile';
  action.value = 'avatar';
  try { if (await props.setAvatar(path)) preview.value = ''; }
  finally { action.value = ''; }
}
// #endif

function inputValue(event: Event) {
  return (event as CustomEvent<{ value: string }>).detail?.value ?? (event.target as HTMLInputElement | null)?.value ?? '';
}
function setEmail(event: Event) { email.value = inputValue(event); }
function setPassword(event: Event) { password.value = inputValue(event); }
function setConfirmation(event: Event) { confirmPassword.value = inputValue(event); }
function confirmExisting(event: Event) {
  setPassword(event);
  if (mode.value === 'existing') void submitEmail();
}
function confirmNew(event: Event) {
  setConfirmation(event);
  void submitEmail();
}
function choose(value: LinkMode | null) {
  noticeArea.value = 'link';
  mode.value = value;
  preview.value = '';
  password.value = '';
  confirmPassword.value = '';
  emailCode.value = '';
  emailConsent.value = false;
  localError.value = '';
  emit('clearNotice');
}
async function saveName(value: string) {
  const clean = value.trim();
  if (props.disabled || clean === props.account.name || !clean) return;
  localError.value = '';
  noticeArea.value = 'profile';
  action.value = 'name';
  try { await props.update(clean); }
  finally { action.value = ''; }
}
async function submitEmail() {
  if (!mode.value || props.disabled) return;
  emit('clearNotice');
  localError.value = '';
  if (!email.value.trim() || !password.value) { localError.value = '请填写邮箱和密码'; return; }
  if (!emailConsent.value) { localError.value = '请确认同意将邮箱用于登录与账号绑定'; return; }
  if (props.emailVerification && !/^\d{6}$/.test(emailCode.value)) { localError.value = '请输入 6 位邮箱验证码'; return; }
  if (mode.value === 'new' && password.value.length < 6) { localError.value = '密码至少需要 6 位'; return; }
  if (mode.value === 'new' && password.value !== confirmPassword.value) {
    localError.value = '两次密码不一致';
    return;
  }
  action.value = 'email';
  try {
    if (await props.link(mode.value, email.value.trim(), password.value, emailCode.value)) {
      mode.value = null;
      email.value = '';
      password.value = '';
      confirmPassword.value = '';
      emailCode.value = '';
    }
  } finally { action.value = ''; }
}
async function requestLinkCode() {
  localError.value = '';
  emit('clearNotice');
  if (!email.value.trim()) { localError.value = '请输入邮箱地址'; return false; }
  if (!emailConsent.value) { localError.value = '请确认同意将邮箱用于登录与账号绑定'; return false; }
  return props.requestCode('link', email.value.trim());
}
function chooseSecurity(panel: typeof security.value) {
  noticeArea.value = 'security';
  const switchingProof = (security.value === 'recover' && panel === 'password') || (security.value === 'password' && panel === 'recover');
  security.value = panel;
  email.value = '';
  currentPassword.value = '';
  if (!switchingProof) {
    nextPassword.value = '';
    confirmNextPassword.value = '';
  }
  emailCode.value = '';
  localError.value = '';
  emit('clearNotice');
}
async function submitVerification() {
  if (props.disabled) return;
  localError.value = '';
  if (!/^\d{6}$/.test(emailCode.value)) { localError.value = '请输入 6 位邮箱验证码'; return; }
  action.value = 'verify';
  try {
    if (await props.verify(emailCode.value)) {
      security.value = null;
      emailCode.value = '';
    }
  } finally { action.value = ''; }
}
async function requestChangeCode() {
  localError.value = '';
  emit('clearNotice');
  const address = email.value.trim().toLowerCase();
  if (!address) { localError.value = '请输入新邮箱地址'; return false; }
  if (address === props.account.email) { localError.value = '新邮箱与当前邮箱相同'; return false; }
  return props.requestCode('changeEmail', address);
}
async function submitChangeEmail() {
  if (props.disabled) return;
  localError.value = '';
  if (!currentPassword.value) { localError.value = '请输入当前密码'; return; }
  if (!/^\d{6}$/.test(emailCode.value)) { localError.value = '请输入发到新邮箱的 6 位验证码'; return; }
  action.value = 'changeEmail';
  try {
    if (await props.changeEmail(email.value.trim(), currentPassword.value, emailCode.value)) {
      security.value = null;
      email.value = currentPassword.value = emailCode.value = '';
    }
  } finally { action.value = ''; }
}
async function submitPassword() {
  if (props.disabled) return;
  localError.value = '';
  const recovery = security.value === 'recover';
  if (recovery && !/^\d{6}$/.test(emailCode.value)) { localError.value = '请输入 6 位邮箱验证码'; return; }
  if (!recovery && !currentPassword.value) { localError.value = '请输入当前密码'; return; }
  if (nextPassword.value.length < 6) { localError.value = '新密码至少需要 6 位'; return; }
  if (nextPassword.value === currentPassword.value) { localError.value = '新密码不能与当前密码相同'; return; }
  if (nextPassword.value !== confirmNextPassword.value) { localError.value = '两次密码不一致'; return; }
  action.value = 'password';
  try {
    if (await props.changePassword(currentPassword.value, nextPassword.value, recovery ? emailCode.value : undefined)) {
      security.value = null;
      currentPassword.value = nextPassword.value = confirmNextPassword.value = emailCode.value = '';
    }
  } finally { action.value = ''; }
}
</script>

<template>
  <view class="account-screen">
    <view class="account-titlebar">
      <text class="account-title">账号设置</text>
      <button class="outline back" :disabled="busy" @tap="emit('close')">返回</button>
    </view>
    <view class="profile-card">
      <view class="account-hero" :class="{ compact: mode }">
        <view class="account-mark" aria-hidden="true">
          <PlayerPortrait :src="preview || avatarUrl(account.avatarKey)" :label="mark" />
        </view>
        <view class="account-person">
          <text class="player-name">{{ account.name }}</text>
          <text class="meta">{{ account.wechatLinked ? '微信账号' : '邮箱账号' }}</text>
        </view>
        <!-- #ifdef MP-WEIXIN -->
        <button v-if="!mode" class="outline avatar-picker" open-type="chooseAvatar" :disabled="busy" @chooseavatar="chooseAvatar">
          {{ account.avatarKey || preview ? '更换头像' : '选择微信头像' }}
        </button>
        <!-- #endif -->
      </view>

      <!-- #ifdef MP-WEIXIN -->
      <view v-if="!mode" class="avatar-details" :class="{ previewing: preview }">
        <text class="meta">{{ preview ? '保存后，同房玩家就能在座位图上看到这个头像。' : '头像选填，保存后会展示给同房玩家。' }}</text>
        <view v-if="preview" class="link-choices">
          <button class="outline" :disabled="busy" @tap="preview = ''">取消</button>
          <button class="gold" :disabled="disabled" @tap="saveAvatar(preview)">{{ action === 'avatar' ? '保存中…' : '保存头像' }}</button>
        </view>
        <button v-else-if="account.avatarKey" class="remove-avatar" :disabled="disabled" @tap="saveAvatar(null)">{{ action === 'avatar' ? '移除中…' : '移除头像' }}</button>
      </view>
      <!-- #endif -->
    </view>

    <view v-if="notice && noticeArea === 'profile'" class="account-notice" :class="{ warning: localError || error }" aria-live="polite">
      {{ notice }}
    </view>

    <view v-if="!mode" class="account-card">
      <view class="section-row"><text class="section-title">游戏昵称</text><text class="meta">最多 12 个字</text></view>
      <form @submit="saveName(submittedNickname($event))">
        <view class="name-form">
          <!-- #ifdef MP-WEIXIN -->
          <input v-model="nickname" name="nickname" type="nickname" class="account-input" aria-label="游戏昵称" maxlength="12" :disabled="busy"
            @blur="nickname = inputValue($event)" confirm-type="done" />
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <input v-model="nickname" name="nickname" class="account-input" aria-label="游戏昵称" maxlength="12" :disabled="busy"
            confirm-type="done" @confirm="saveName(nickname)" />
          <!-- #endif -->
          <button class="gold save-name" form-type="submit" :disabled="disabled || !changed || !nickname.trim()">
            {{ action === 'name' ? '保存中…' : '保存' }}
          </button>
        </view>
      </form>
      <!-- #ifdef MP-WEIXIN -->
      <text class="meta">点输入框可选用微信昵称。保存后，建房和入房会默认填入。</text>
      <!-- #endif -->
      <!-- #ifndef MP-WEIXIN -->
      <text class="meta">创建或加入新房间时默认使用这个昵称。</text>
      <!-- #endif -->
    </view>

    <view class="account-card">
      <text class="section-title">{{ mode ? mode === 'existing' ? '绑定已有游戏账号' : '为当前账号开通' : '邮箱登录' }}</text>
      <view v-if="account.email" class="linked-email">
        <text class="email-value">{{ account.email }}</text>
        <text class="linked-tag">{{ emailVerification ? account.emailVerified ? '已验证' : '待验证' : '已开通' }}</text>
      </view>
      <template v-else-if="!mode">
        <text class="meta">已经用邮箱玩过，可绑定原游戏账号。首次使用邮箱，可为当前微信账号开通邮箱登录。</text>
        <view class="link-choices">
          <button class="outline" :disabled="disabled" @tap="choose('existing')">绑定已有游戏账号</button>
          <button class="outline" :disabled="disabled" @tap="choose('new')">为当前账号开通</button>
        </view>
      </template>
      <template v-else>
        <text class="meta">{{ mode === 'existing' ? '绑定后沿用邮箱账号的昵称和游戏身份。如果邮箱账号尚未设置头像，将保留你在微信端选择的头像。' : '为当前微信账号添加邮箱和密码，保留昵称、头像和游戏身份。' }}</text>
        <view class="account-fields">
          <view class="account-field">
            <text>邮箱</text>
            <input :value="email" @input="setEmail" @blur="setEmail" class="account-input" aria-label="邮箱" type="text" placeholder="you@example.com" maxlength="254" :disabled="busy" />
          </view>
          <view class="account-field">
            <text>{{ mode === 'existing' ? '原账号密码' : '设置密码' }}</text>
            <input :value="password" @input="setPassword" @blur="setPassword" class="account-input" :aria-label="mode === 'existing' ? '原账号密码' : '设置密码'" password
              placeholder="至少 6 位" maxlength="128" :disabled="busy" :confirm-type="mode === 'existing' ? 'done' : 'next'"
              @confirm="confirmExisting" />
          </view>
          <view v-if="mode === 'new'" class="account-field">
            <text>确认密码</text>
            <input :value="confirmPassword" @input="setConfirmation" @blur="setConfirmation" class="account-input" aria-label="确认密码" password
              placeholder="再输入一次密码" maxlength="128" :disabled="busy" confirm-type="done" @confirm="confirmNew" />
          </view>
        </view>
        <checkbox-group @change="emailConsent = $event.detail.value.includes('accepted')">
          <label class="email-consent"><checkbox value="accepted" :checked="emailConsent" color="#96723d" />同意将邮箱用于账号验证与登录</label>
        </checkbox-group>
        <EmailCodeField v-if="emailVerification" purpose="link" :email="email" :account="account.gameId" v-model="emailCode" :disabled="disabled" :sending="sendingCode" :request="requestLinkCode" />
        <view class="link-choices">
          <button class="outline" :disabled="busy" @tap="choose(null)">取消</button>
          <button class="gold" :disabled="disabled" @tap="submitEmail">{{ action === 'email' ? '正在提交…' : mode === 'existing' ? '验证并绑定' : '开通邮箱登录' }}</button>
        </view>
      </template>
      <view v-if="notice && noticeArea === 'link'" class="account-notice" :class="{ warning: localError || error }" aria-live="polite">{{ notice }}</view>
    </view>

    <view v-if="account.email && (emailVerification || passwordChange)" class="account-card">
      <text class="section-title">账号安全</text>
      <text v-if="emailVerification && !account.emailVerified" class="meta">验证邮箱后，可用验证码找回密码。</text>
      <view v-if="!security" class="link-choices">
        <button v-if="emailVerification && !account.emailVerified" class="outline" :disabled="disabled" @tap="chooseSecurity('verify')">验证邮箱</button>
        <button v-if="emailAccountSettings" class="outline" :disabled="disabled" @tap="chooseSecurity('changeEmail')">更换邮箱</button>
        <button v-if="passwordChange" class="outline" :disabled="disabled" @tap="chooseSecurity('password')">修改密码</button>
      </view>
      <template v-else-if="security === 'verify'">
        <EmailCodeField purpose="verify" :email="account.email || ''" :account="account.gameId" v-model="emailCode" :disabled="disabled" :sending="sendingCode" :request="() => requestCode('verify')" />
        <view class="link-choices">
          <button class="outline" :disabled="busy" @tap="chooseSecurity(null)">取消</button>
          <button class="gold" :disabled="disabled" @tap="submitVerification">{{ action === 'verify' ? '正在验证…' : '确认验证' }}</button>
        </view>
      </template>
      <template v-else-if="security === 'changeEmail'">
        <text class="meta">验证码发到新邮箱。更换后用新邮箱登录和找回密码，其他设备需重新登录。</text>
        <view class="account-field">
          <text>新邮箱地址</text>
          <input v-model="email" class="account-input" aria-label="新邮箱地址" maxlength="254" :disabled="busy" placeholder="you@example.com" />
        </view>
        <view class="account-field">
          <text>当前密码</text>
          <input v-model="currentPassword" class="account-input" aria-label="当前密码" password maxlength="128" :disabled="busy" />
        </view>
        <EmailCodeField v-model="emailCode" purpose="changeEmail" :email="email" :account="account.gameId"
          :disabled="disabled" :sending="sendingCode" :request="requestChangeCode" />
        <view class="link-choices">
          <button class="outline" :disabled="busy" @tap="chooseSecurity(null)">取消</button>
          <button class="gold" :disabled="disabled" @tap="submitChangeEmail">{{ action === 'changeEmail' ? '正在更换…' : '确认更换邮箱' }}</button>
        </view>
      </template>
      <template v-else>
        <EmailCodeField v-if="security === 'recover'" purpose="reset" :email="account.email || ''"
          v-model="emailCode" :disabled="disabled" :sending="sendingCode" :request="() => requestCode('reset', account.email || '')" />
        <view v-else class="account-field">
          <text>当前密码</text>
          <input v-model="currentPassword" class="account-input" aria-label="当前密码" password maxlength="128" :disabled="busy" confirm-type="next" />
        </view>
        <button v-if="emailAccountSettings && account.emailVerified" class="proof-switch" :disabled="disabled"
          @tap="chooseSecurity(security === 'recover' ? 'password' : 'recover')">{{ security === 'recover' ? '使用当前密码' : '忘记当前密码？用邮箱验证' }}</button>
        <view class="account-field">
          <text>新密码</text>
          <input v-model="nextPassword" class="account-input" aria-label="新密码" password maxlength="128" :disabled="busy" placeholder="至少 6 位" confirm-type="next" />
        </view>
        <view class="account-field">
          <text>确认新密码</text>
          <input v-model="confirmNextPassword" class="account-input" aria-label="确认新密码" password maxlength="128" :disabled="busy" confirm-type="done" @confirm="submitPassword" />
        </view>
        <view class="link-choices">
          <button class="outline" :disabled="busy" @tap="chooseSecurity(null)">取消</button>
          <button class="gold" :disabled="disabled" @tap="submitPassword">{{ action === 'password' ? '正在保存…' : '保存新密码' }}</button>
        </view>
      </template>
      <view v-if="notice && noticeArea === 'security'" class="account-notice" :class="{ warning: localError || error }" aria-live="polite">{{ notice }}</view>
    </view>

    <view v-if="!mode" class="account-footer">
      <view class="footer-links">
        <button @tap="emit('policy', 'terms')">用户服务协议</button>
        <button @tap="emit('policy', 'privacy')">隐私政策</button>
      </view>
      <view class="footer-links account-actions">
        <button :disabled="disabled" @tap="emit('logout')">退出登录</button>
        <button :disabled="disabled" @tap="emit('delete')">注销账号</button>
      </view>
      <!-- #ifdef MP-WEIXIN -->
      <MiniProgramVersion />
      <!-- #endif -->
    </view>
  </view>
</template>

<style scoped>
.proof-switch { margin: 0; padding: 0 4px; justify-self: start; background: transparent; color: var(--ww-accent); font-size: 13px; line-height: 44px; }
.proof-switch::after { border: 0; }
.email-consent { display: flex; align-items: center; gap: 6px; min-height: 44px; color: #c4d2c1; font-size: 13px; }
.account-footer { border-top: 1px solid var(--ww-divider); text-align: center; }
.footer-links { display: flex; justify-content: center; gap: 14px; }
.footer-links button { margin: 0; background: transparent; color: #d9c79c; font-size: 13px; line-height: 44px; padding: 0 8px; }
.footer-links button::after { border: 0; }
.account-actions button { color: #c5cdbc; }
.account-actions button:last-child { color: var(--ww-danger); }
.account-screen { display: grid; gap: 12px; padding-top: 12px; }
.account-titlebar, .section-row, .linked-email { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.account-title { color: var(--ww-ink); font-size: 26px; font-weight: 750; letter-spacing: .03em; }
.profile-card { border-radius: var(--ww-radius-lg); border: 1px solid var(--ww-line); background: linear-gradient(115deg, #243c32, var(--ww-surface)); }
.account-hero { display: flex; align-items: center; gap: 13px; padding: 15px 16px; }
.account-mark { width: 44px; height: 44px; flex: none; display: grid; place-items: center; border: 1px solid #e2c27b; border-radius: 50%; color: #211b10; background: #e5c883; font-size: 19px; font-weight: 750; }
.account-hero.compact { padding-block: 9px; }
.account-hero.compact .account-mark { width: 36px; height: 36px; font-size: 16px; }
.account-person, .account-card, .account-field, .account-fields { min-width: 0; display: grid; gap: 9px; }
.account-person { gap: 2px; }
.account-hero .avatar-picker { margin-left: auto; flex: none; }
.avatar-details { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 15px; padding: 8px 0; border-top: 1px solid var(--ww-divider); }
.avatar-details.previewing { display: grid; padding-bottom: 12px; }
.remove-avatar { flex: none; margin: 0; padding: 0 4px; min-height: 36px; line-height: 36px; background: transparent; color: var(--ww-accent); font-size: 12px; }
.remove-avatar::after { border: none; }
.player-name { color: var(--ww-ink); font-size: 16px; font-weight: 720; overflow-wrap: anywhere; }
.meta { color: #bac7b4; font-size: 12px; line-height: 1.5; }
.account-card { padding: 13px; border-radius: var(--ww-radius); border: 1px solid var(--ww-divider); background: var(--ww-surface); }
.section-title { color: var(--ww-ink); font-size: 15px; font-weight: 680; }
.name-form, .link-choices { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; }
.link-choices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.account-input { min-width: 0; height: 44px; padding: 0 11px; border: 1px solid var(--ww-input-line); background: var(--ww-field); color: var(--ww-ink); border-radius: var(--ww-radius-sm); font-size: 15px; }
.account-field { color: #dbd8bf; font-size: 12px; gap: 5px; }
.gold, .outline { margin: 0; min-height: 44px; line-height: 42px; border: 1px solid var(--ww-line); border-radius: var(--ww-radius-sm); font-size: 13px; font-weight: 650; padding: 0 10px; }
.gold { color: var(--ww-on-accent); background: var(--ww-accent); border-color: transparent; }
.outline { color: var(--ww-ink); background: var(--ww-raised); }
.back { min-width: 64px; }
.save-name { min-width: 68px; }
button[disabled] { background: #29362c; color: #b1b6a2; border-color: #7a80645c; }
.linked-email { align-items: baseline; font-size: 14px; }
.email-value { overflow-wrap: anywhere; color: #e9dab6; }
.linked-tag { color: #bedec8; font-size: 12px; white-space: nowrap; }
.account-notice { padding: 9px 11px; border-radius: var(--ww-radius-sm); background: #203a2c; color: #d2e9d4; font-size: 13px; }
.account-notice.warning { color: #ffe3bd; background: #382d1f; }
.account-input:focus { border-color: var(--ww-accent); }
.gold:not([disabled]):active { background: var(--ww-accent-hover); }
.outline:not([disabled]):active { background: var(--ww-hover); }
/* #ifdef H5 */
@media (hover: hover) and (pointer: fine) {
  .gold:not([disabled]):hover { background: var(--ww-accent-hover); }
  .outline:not([disabled]):hover { background: var(--ww-hover); border-color: var(--ww-input-line); }
}
/* #endif */
</style>
