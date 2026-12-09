import { ref, shallowRef } from 'vue';
import { CommandError, openGameSocket } from './realtime';
import { serverOrigin as origin } from './server';
// #ifdef MP-WEIXIN
import { readAvatarPixels } from './wechatAvatar';
// #endif
import type { AccountProfile, ActionContext, RoomSettings, RoomState, Session } from './protocol';

const socketUrl = /^https?:\/\/[^/?#\s]+$/.test(origin) ? origin.replace(/^http/, 'ws') + '/realtime/v1' : '';

interface SavedRoom {
  session: Session | null;
  code: string;
  receipt: ActionContext | null;
}

export function useRoom() {
  const key = 'ww:room:v1:' + origin;
  const saved: Partial<SavedRoom> = uni.getStorageSync(key) || {};
  const session = shallowRef(saved.session || null);
  const state = shallowRef<RoomState | null>(null);
  const status = ref<'offline' | 'connecting' | 'online'>('offline');
  const error = ref('');
  const feedback = ref('');
  const emailVerification = ref(false);
  const emailAccountSettings = ref(false);
  const passwordChange = ref(false);
  const busy = ref(false);
  const pendingAction = ref('');
  let lastRoom = saved.code || '';
  let receipt = saved.receipt || null;
  let socket: ReturnType<typeof openGameSocket> | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let backoff = 500;
  let foreground = false;

  function save() {
    try { uni.setStorageSync(key, { session: session.value, code: lastRoom, receipt } satisfies SavedRoom); }
    catch { /* The live connection still works if storage is unavailable. */ }
  }
  function clearRoom() {
    lastRoom = '';
    receipt = null;
    state.value = null;
    save();
  }
  function expire() {
    session.value = null;
    clearRoom();
    feedback.value = '';
    error.value = '登录已失效，请重新登录';
  }
  function lost(message: string) {
    status.value = 'offline';
    error.value = message;
    clearTimeout(retry);
    if (!foreground) return;
    retry = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 5000);
  }

  async function connect() {
    clearTimeout(retry);
    if (!foreground) return;
    socket?.close();
    if (!socketUrl) { error.value = '请配置游戏服务器地址'; return; }
    status.value = 'connecting';
    const connection = openGameSocket(socketUrl, session.value?.token || null, (data) => {
      if (socket === connection) state.value = data;
    }, expire, (message) => {
      if (socket === connection) lost(message);
    });
    socket = connection;
    try {
      const authenticated = await connection.ready;
      if (socket !== connection) return;
      error.value = '';
      if (session.value && !authenticated) expire();
      try {
        const options = await connection.command<{ emailVerification: boolean; emailAccountSettings?: boolean; passwordChange: boolean }>('getAuthOptions');
        if (socket !== connection) return;
        emailVerification.value = options.emailVerification;
        emailAccountSettings.value = !!options.emailAccountSettings;
        passwordChange.value = options.passwordChange;
      } catch (err) {
        if (!(err instanceof CommandError)) throw err;
        emailVerification.value = false;
        emailAccountSettings.value = false;
        passwordChange.value = false;
      }
      if (authenticated && session.value) {
        try {
          const profile = await connection.command<AccountProfile>('getProfile');
          if (socket !== connection || !session.value) return;
          saveSession({ ...profile, token: session.value.token });
        } catch (err) {
          if (!(err instanceof CommandError)) throw err; // Older backends still support gameplay.
        }
      }
      if (lastRoom && authenticated) {
        try { await connection.command('joinRoom', { code: lastRoom }); }
        catch (err) {
          if (!(err instanceof CommandError)) throw err;
          if (socket !== connection) return;
          clearRoom();
          error.value = err.message;
        }
      }
      if (socket !== connection) return;
      if (receipt && state.value) {
        const action = receipt;
        const info = await connection.command<{ committed: boolean }>('actionReceipt', action);
        if (socket !== connection) return;
        feedback.value = info.committed ? '已确认上次操作提交成功'
          : action.phaseId === state.value?.phaseId ? '未查到上次回执，请根据当前状态确认'
            : '阶段已推进，请查看当前状态';
        receipt = null;
        save();
      }
      status.value = 'online';
      backoff = 500;
    } catch (err) {
      if (socket !== connection) return;
      connection.close();
      lost(err instanceof Error ? err.message : '连接游戏服务器失败');
    }
  }

  function resume() {
    foreground = true;
    backoff = 500;
    void connect();
  }
  function pause() {
    foreground = false;
    clearTimeout(retry);
    const old = socket;
    socket = null;
    old?.close();
    status.value = 'offline';
  }

  async function run<T>(work: (connection: ReturnType<typeof openGameSocket>) => Promise<T>, event = '') {
    if (!socket || status.value !== 'online' || busy.value) return false;
    const connection = socket;
    busy.value = true;
    pendingAction.value = event;
    error.value = '';
    feedback.value = '';
    try { await work(connection); return true; }
    catch (err) {
      if (socket === connection) error.value = err instanceof Error ? err.message : '操作失败';
      return false;
    } finally {
      pendingAction.value = '';
      busy.value = false;
    }
  }

  function saveSession(result: Session) {
    session.value = {
      token: result.token, email: result.email, name: result.name, gameId: result.gameId,
      wechatLinked: result.wechatLinked, avatarKey: result.avatarKey, emailVerified: result.emailVerified,
    };
    save();
  }

  function authenticate(event: 'login' | 'register', payload: { email: string; password: string; name: string; code?: string }) {
    return run(async connection => saveSession(await connection.command<Session>(event, payload)));
  }
  async function authenticateWeChat() {
    // #ifdef MP-WEIXIN
    return run(async connection => {
      const code = await new Promise<string>((resolve, reject) => {
        uni.login({
          provider: 'weixin',
          success: result => result.code ? resolve(result.code) : reject(new Error('微信未返回登录凭证，请重试')),
          fail: () => reject(new Error('微信登录未完成，请重试')),
        });
      });
      saveSession(await connection.command<Session>('loginWeChat', { code }));
    });
    // #endif
  }
  function updateProfile(name: string, avatarPath?: string) {
    return run(async connection => {
      const payload: { name: string; avatarPixels?: string } = { name };
      // #ifdef MP-WEIXIN
      if (avatarPath) payload.avatarPixels = await readAvatarPixels(avatarPath);
      // #endif
      const profile = await connection.command<AccountProfile>('updateProfile', payload);
      if (session.value) saveSession({ ...profile, token: session.value.token });
      feedback.value = avatarPath ? '头像和昵称已保存' : '昵称已保存';
    });
  }
  function linkEmail(mode: 'existing' | 'new', email: string, password: string, code?: string) {
    return run(async connection => {
      const profile = await connection.command<AccountProfile & { token?: string }>('linkEmail', { mode, email, password, code });
      if (!session.value) return;
      const token = profile.token || session.value.token;
      if (profile.gameId !== session.value.gameId) clearRoom();
      saveSession({ ...profile, token });
      feedback.value = mode === 'existing' ? '已绑定原邮箱账号' : '已开通邮箱登录';
    });
  }
  function requestEmailCode(purpose: 'register' | 'link' | 'verify' | 'reset' | 'changeEmail', email?: string) {
    return run(async connection => {
      await connection.command('requestEmailCode', { purpose, email });
    }, 'requestEmailCode');
  }
  function verifyEmail(code: string) {
    return run(async connection => {
      const profile = await connection.command<AccountProfile>('verifyEmail', { code });
      if (session.value) saveSession({ ...profile, token: session.value.token });
      feedback.value = '邮箱已验证，可用于找回密码';
    }, 'verifyEmail');
  }
  function changeEmail(email: string, currentPassword: string, code: string) {
    return run(async connection => {
      const token = session.value?.token;
      const profile = await connection.command<AccountProfile>('changeEmail', { email, currentPassword, code });
      if (!token || session.value?.token !== token) return;
      saveSession({ ...profile, token });
      feedback.value = '邮箱已更换，可用新邮箱登录和找回密码';
    }, 'changeEmail');
  }
  function changePassword(currentPassword: string, password: string, code?: string) {
    return run(async connection => {
      await connection.command('changePassword', code === undefined ? { currentPassword, password } : { code, password });
      feedback.value = '密码已更新，其他设备需要重新登录';
    }, 'changePassword');
  }
  function resetPassword(email: string, code: string, password: string) {
    return run(async connection => {
      await connection.command('resetPassword', { email, code, password });
      feedback.value = '密码已重置，请使用新密码登录';
    }, 'resetPassword');
  }
  async function setAvatar(path: string | null) {
    // #ifdef MP-WEIXIN
    return run(async connection => {
      const token = session.value?.token;
      const pixels = path ? await readAvatarPixels(path) : null;
      const result = await connection.command<{ avatarKey: string | null }>('setAvatar', { pixels });
      if (!session.value || session.value.token !== token) return;
      saveSession({ ...session.value, avatarKey: result.avatarKey });
      feedback.value = path ? '头像已保存' : '已移除头像';
    }, 'setAvatar');
    // #endif
    // #ifndef MP-WEIXIN
    return false;
    // #endif
  }
  function enter(code: string, name?: string) {
    return run(async connection => {
      await connection.command('joinRoom', { code, name });
      lastRoom = code;
      save();
    });
  }
  function createRoom(name: string, settings: RoomSettings) {
    return run(async connection => {
      const { roomCode } = await connection.command<{ roomCode: string }>('createRoom', { name, settings });
      lastRoom = roomCode;
      save();
    });
  }

  function action(event: string, payload: object = {}, label = '已提交', expectedPhase = state.value?.phaseId) {
    return run(async connection => {
      const room = state.value;
      if (!room || room.phaseId !== expectedPhase) throw new CommandError('阶段已变化，请根据当前页面重新操作');
      const context = {
        roomCode: room.roomCode, gameId: room.gameId, phaseId: room.phaseId,
        actionId: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
      };
      // Intentionally leaving does not qualify for automatic room restore.
      const leaving = event === 'leaveRoom';
      if (leaving) {
        lastRoom = '';
        receipt = null;
      } else receipt = context;
      save();
      try {
        await connection.command(event, { ...payload, _context: context });
      } catch (err) {
        if (err instanceof CommandError) {
          if (leaving && session.value) lastRoom = room.roomCode;
          receipt = null;
          save();
        }
        else {
          if (leaving) clearRoom();
          if (socket === connection) void connect();
        }
        throw err;
      }
      if (leaving) clearRoom();
      receipt = null;
      if (!leaving && state.value?.phaseId === context.phaseId) feedback.value = label;
      save();
    }, event);
  }
  function logout() {
    return run(async connection => {
      await connection.command('logout');
      session.value = null;
      clearRoom();
      error.value = '';
    });
  }
  function deleteAccount() {
    return run(async connection => {
      await connection.command('deleteAccount', { confirmed: true });
      session.value = null;
      clearRoom();
      uni.removeStorageSync(key);
    });
  }
  return {
    session, state, status, feedback, error, busy, pendingAction, emailVerification, emailAccountSettings, passwordChange,
    resume, pause, authenticate, authenticateWeChat, updateProfile, setAvatar, linkEmail, requestEmailCode,
    verifyEmail, changeEmail, changePassword, resetPassword, enter, createRoom, action, logout, deleteAccount,
  };
}
