// 已登录首页：创建房间 / 加入房间
import { el, toast, clearDraft, getDraft, setPending } from '../ui.js';
import { net, session, setPlayerName, playerName, store } from '../net.js';
import { buildSettingsForm } from '../components/settingsForm.js';
import { atmosphere, versionBadge } from '../components/atmosphere.js';
import { DEFAULT_BOARDS, DEFAULT_RULES, DEFAULT_PLAYER_COUNT } from '../constants.js';

let accountOpen = false;
let tab = null; // 'create' | 'join'，null 表示按 URL 推断

export function renderHome(root, { onLogout }) {
  const acct = session();
  const urlRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
  if (tab === null) tab = urlRoom ? 'join' : 'create';

  let busy = false;
  if (accountOpen) {
    const profileName = el('input', { class: 'input', id: 'profile-name', maxlength: 12, value: acct.name });
    const status = el('p', { class: 'hint', role: 'status', 'aria-live': 'polite' }, '新房间默认使用这个昵称。');
    const save = el('button', { class: 'btn-primary', type: 'submit', disabled: true }, '保存昵称');
    profileName.addEventListener('input', () => { save.disabled = busy || !profileName.value.trim() || profileName.value.trim() === acct.name; });
    const form = el('form', { class: 'col', submit: async event => {
      event.preventDefault();
      const name = profileName.value.trim();
      if (busy || !name || name === acct.name) return;
      busy = true;
      profileName.disabled = true;
      setPending(save, true);
      try {
        const previous = acct.name;
        const result = await net.updateProfile(name);
        if (playerName() === previous) setPlayerName(result.name);
        if (getDraft('home-name') === previous) clearDraft('home-name');
        acct.name = result.name;
        profileName.value = result.name;
        status.textContent = '昵称已保存';
      } catch (error) { status.textContent = error.message; }
      finally {
        busy = false;
        profileName.disabled = false;
        setPending(save, false);
        save.disabled = profileName.value.trim() === acct.name;
      }
    } }, [el('div', { class: 'field' }, [el('label', { for: 'profile-name' }, '游戏昵称'), profileName]), status, save]);
    root.appendChild(el('div', { class: 'view home-view view-enter' }, [
      atmosphere({ compact: true }),
      el('section', { class: 'home-content' }, [
        el('header', { class: 'account-bar glass' }, [
          el('h1', { class: 'screen-title account-title' }, '账号设置'),
          el('button', { class: 'link-btn', type: 'button', click: () => { if (!busy) { accountOpen = false; rerender(); } } }, '返回'),
        ]),
        el('section', { class: 'card glass col account-settings' }, [
          form,
          el('div', { class: 'field account-settings-email' }, [el('span', { class: 'hint' }, '登录邮箱'), el('p', {}, acct.email)]),
        ]),
        el('button', { class: 'link-btn account-logout', type: 'button', click: () => { if (!busy) return onLogout(); } }, '退出登录'),
      ]),
    ]));
    return;
  }

  const nameInput = el('input', {
    class: 'input', type: 'text', maxlength: 12, placeholder: '其他人看到的名字',
    value: playerName() || acct.name || '', draftKey: 'home-name', id: 'home-name',
  });
  const joinCode = el('input', {
    class: 'input input-code', type: 'text', maxlength: 6, placeholder: 'ABC123',
    value: urlRoom, draftKey: 'home-room', id: 'home-room', autocapitalize: 'characters', spellcheck: false,
  });

  let initialSettings = { playerCount: DEFAULT_PLAYER_COUNT, judgeMode: false,
    roles: { ...DEFAULT_BOARDS[DEFAULT_PLAYER_COUNT] }, rules: { ...DEFAULT_RULES } };
  try {
    const saved = JSON.parse(store.get('ww_last_settings') || 'null');
    if (saved && DEFAULT_BOARDS[saved.playerCount] && saved.roles && saved.rules) initialSettings = saved;
  } catch (_e) { /* Invalid saved preferences fall back to the standard board. */ }
  const settingsForm = buildSettingsForm(initialSettings);

  async function createRoom() {
    if (busy || !settingsForm.valid) return;
    const name = nameInput.value.trim();
    if (!name) return toast('请输入昵称', true);
    busy = true;
    setPending(tab === 'join' ? joinBtn : createBtn, true);
    setPlayerName(name);
    try {
      const res = await net.emit('createRoom', { name, settings: settingsForm.getConfig() });
      store.set('ww_last_room', res.roomCode);
    } catch (e) { toast(e.message, true); } finally { busy = false; setPending(tab === 'join' ? joinBtn : createBtn, false); createBtn.disabled = !settingsForm.valid; }
  }

  async function joinRoom() {
    if (busy) return;
    const name = nameInput.value.trim();
    const code = joinCode.value.trim().toUpperCase();
    if (!name) return toast('请输入昵称', true);
    if (!/^[A-Z2-9]{6}$/.test(code)) return toast('请输入有效的 6 位房间号', true);
    busy = true;
    setPending(tab === 'join' ? joinBtn : createBtn, true);
    setPlayerName(name);
    try {
      await net.emit('joinRoom', { code, name });
      store.set('ww_last_room', code);
      clearDraft('home-room');
    } catch (e) { toast(e.message, true); } finally { busy = false; setPending(tab === 'join' ? joinBtn : createBtn, false); createBtn.disabled = !settingsForm.valid; }
  }

  function buildPanel() {
    const form = tab === 'join'
      ? el('form', { class: 'card glass col join-form', submit: (e) => { e.preventDefault(); joinRoom(); } }, [
        el('div', { class: 'field' }, [el('label', { for: 'home-room' }, '房间号'), joinCode]),
        el('div', { class: 'field' }, [el('label', { for: 'home-name' }, '昵称'), nameInput]),
        joinBtn,
        el('div', { class: 'hint' }, '扫房主分享的二维码，或手动输入 6 位房间号'),
      ])
      : el('form', { class: 'card glass col create-form', submit: (e) => { e.preventDefault(); createRoom(); } }, [
        el('div', { class: 'field' }, [el('label', { for: 'home-name' }, '你的昵称'), nameInput]),
        settingsForm.root,
        createBtn,
      ]);
    return form;
  }

  // 板子人数不匹配时直接禁用创建按钮，而不是等他点下去再被服务端拒绝
  const joinBtn = el('button', { class: 'btn-primary btn-big', type: 'submit' }, '进入房间');
  const createBtn = el('button', { class: 'btn-primary btn-big', type: 'submit' }, '创建房间');
  function syncCreateButton({ ok }) {
    if (ok) store.set('ww_last_settings', JSON.stringify(settingsForm.getConfig()));
    createBtn.disabled = busy || !ok;
    createBtn.textContent = ok ? '创建房间' : '角色配置不合法';
  }
  settingsForm.onChange = syncCreateButton;
  syncCreateButton({ ok: settingsForm.valid });

  root.appendChild(el('div', { class: 'view home-view view-enter' }, [
    atmosphere({ compact: true }),
    el('section', { class: 'home-content' }, [
    el('div', { class: 'account-bar glass' }, [
      el('span', { class: 'account-name' }, `👤 ${acct.name || acct.email}`),
      el('button', { class: 'btn-ghost account-entry', type: 'button', click: () => { if (!busy) { accountOpen = true; rerender(); } } }, '账号设置'),
    ]),
    el('h1', { class: 'screen-title' }, tab === 'join' ? '加入房间' : '创建房间'),
    el('div', { class: 'tabs glass' }, [
      el('button', {
        class: 'tab' + (tab === 'create' ? ' active' : ''), type: 'button', 'aria-pressed': String(tab === 'create'),
        click: () => { if (busy) return; tab = 'create'; rerender(); },
      }, '创建房间'),
      el('button', {
        class: 'tab' + (tab === 'join' ? ' active' : ''), type: 'button', 'aria-pressed': String(tab === 'join'),
        click: () => { if (busy) return; tab = 'join'; rerender(); },
      }, '加入房间'),
    ]),
    buildPanel(),
    versionBadge(),
    ]),
  ]));

  // 切 Tab 时保留已输入的昵称，避免重新输入
  function rerender() {
    root.innerHTML = '';
    renderHome(root, { onLogout });
  }
}

export function resetHomeTab() { tab = null; accountOpen = false; }
