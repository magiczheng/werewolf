import { net } from '../net.js';
import { el, setPending } from '../ui.js';
import { emailCodeField } from './emailCode.js';

function passwordField(id, label, autocomplete) {
  const input = el('input', {
    class: 'input', type: 'password', id, autocomplete, required: true, maxlength: 128,
  });
  return { input, field: el('div', { class: 'field' }, [el('label', { for: id }, label), input]) };
}

function securityForm(fields, label, submit) {
  const status = el('p', { class: 'hint email-feedback', role: 'status', hidden: true });
  const save = el('button', { class: 'btn-primary', type: 'submit' }, label);
  return el('form', { class: 'col', submit: async event => {
    event.preventDefault();
    if (save.disabled) return;
    setPending(save, true);
    status.hidden = false;
    status.textContent = '正在提交…';
    try { status.textContent = await submit(); }
    catch (error) { status.textContent = error.message; }
    finally { setPending(save, false); }
  } }, [...fields, save, status]);
}

export function accountSecurity() {
  const current = passwordField('current-password', '当前密码', 'current-password');
  const next = passwordField('new-password', '新密码', 'new-password');
  const confirm = passwordField('confirm-password', '确认新密码', 'new-password');
  const change = securityForm([current.field, next.field, confirm.field], '保存新密码', async () => {
    if (next.input.value !== confirm.input.value) throw new Error('两次密码不一致');
    await net.emit('changePassword', { currentPassword: current.input.value, password: next.input.value });
    current.input.value = next.input.value = confirm.input.value = '';
    return '密码已更新，其他设备需要重新登录';
  });

  const nodes = [];
  if (window.__WW_EMAIL_VERIFICATION__) {
    const state = el('p', { class: 'hint', role: 'status' }, '正在读取邮箱验证状态…');
    const code = emailCodeField('verify-email-code', () => net.emit('requestEmailCode', { purpose: 'verify' }));
    const verify = securityForm([code.field], '确认验证', async () => {
      await net.emit('verifyEmail', { code: code.input.value.trim() });
      state.textContent = '邮箱已验证，可用于找回密码';
      verify.hidden = true;
      return '邮箱已验证';
    });
    verify.hidden = true;
    void net.emit('getProfile').then(profile => {
      state.textContent = profile.emailVerified ? '邮箱已验证，可用于找回密码' : '验证邮箱后，可用验证码找回密码';
      verify.hidden = !!profile.emailVerified;
    }).catch(error => { state.textContent = error.message; });
    nodes.push(state, verify);
  }

  return el('section', { class: 'card glass col account-settings' }, [
    el('h2', { class: 'security-heading' }, '账号安全'),
    ...nodes,
    el('details', { class: 'account-password' }, [el('summary', {}, '修改密码'), change]),
  ]);
}
