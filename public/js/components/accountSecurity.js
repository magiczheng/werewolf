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

export function accountSecurity(showEmail) {
  let currentEmail = '';
  const current = passwordField('current-password', '当前密码', 'current-password');
  const next = passwordField('new-password', '新密码', 'new-password');
  const confirm = passwordField('confirm-password', '确认新密码', 'new-password');
  const recovery = emailCodeField('password-recovery-code', { purpose: 'reset', address: () => currentEmail,
    request: () => net.emit('requestEmailCode', { purpose: 'reset', email: currentEmail }) });
  const switchProof = el('button', { class: 'link-btn', type: 'button', hidden: true, click: () => {
    useRecovery(recovery.field.hidden);
  } }, '忘记当前密码？用邮箱验证');
  function useRecovery(on) {
    current.field.hidden = on;
    current.input.disabled = on;
    current.input.value = '';
    recovery.field.hidden = !on;
    recovery.input.disabled = !on;
    recovery.input.value = '';
    switchProof.textContent = on ? '使用当前密码' : '忘记当前密码？用邮箱验证';
    recovery.refresh();
  }
  useRecovery(false);
  const change = securityForm([current.field, recovery.field, switchProof, next.field, confirm.field], '保存新密码', async () => {
    if (next.input.value.length < 6) throw new Error('新密码至少需要 6 位');
    if (next.input.value === current.input.value) throw new Error('新密码不能与当前密码相同');
    if (next.input.value !== confirm.input.value) throw new Error('两次密码不一致');
    const proof = recovery.field.hidden ? { currentPassword: current.input.value } : { code: recovery.input.value.trim() };
    await net.emit('changePassword', { ...proof, password: next.input.value });
    useRecovery(false);
    current.input.value = next.input.value = confirm.input.value = '';
    return '密码已更新，其他设备需要重新登录';
  });

  const nodes = [];
  if (window.__WW_EMAIL_VERIFICATION__) {
    const state = el('p', { class: 'hint', role: 'status' }, '正在读取邮箱验证状态…');
    const code = emailCodeField('verify-email-code', { purpose: 'verify', address: () => currentEmail,
      request: () => net.emit('requestEmailCode', { purpose: 'verify' }) });
    const address = el('input', { id: 'replacement-email', class: 'input', type: 'email', required: true,
      autocomplete: 'email', maxlength: 254, placeholder: 'you@example.com' });
    const proof = passwordField('email-password', '当前密码', 'current-password');
    const target = emailCodeField('change-email-code', { purpose: 'changeEmail', address: () => address.value, account: () => currentEmail,
      request: () => {
        if (!address.reportValidity()) throw new Error('请输入有效的新邮箱地址');
        if (address.value.trim().toLowerCase() === currentEmail) throw new Error('新邮箱与当前邮箱相同');
        return net.emit('requestEmailCode', { purpose: 'changeEmail', email: address.value.trim() });
      } });
    address.addEventListener('input', target.refresh);
    const replace = securityForm([
      el('p', { class: 'hint' }, '验证码发到新邮箱。更换后用新邮箱登录和找回密码，其他设备需重新登录。'),
      el('div', { class: 'field' }, [el('label', { for: address.id }, '新邮箱地址'), address]), proof.field, target.field,
    ], '确认更换邮箱', async () => {
      const result = await net.changeEmail(address.value.trim(), proof.input.value, target.input.value.trim());
      currentEmail = result.email;
      showEmail(currentEmail);
      state.textContent = '邮箱已更换并验证，可用新邮箱登录和找回密码';
      switchProof.hidden = false;
      verify.hidden = true;
      useRecovery(false);
      details.open = false;
      address.value = proof.input.value = target.input.value = '';
      target.refresh();
      return '邮箱已更换';
    });
    const details = el('details', { class: 'account-password', hidden: true }, [el('summary', {}, '更换邮箱'), replace]);
    const verify = securityForm([code.field], '确认验证', async () => {
      await net.emit('verifyEmail', { code: code.input.value.trim() });
      state.textContent = '邮箱已验证，可用于找回密码';
      switchProof.hidden = false;
      verify.hidden = true;
      return '邮箱已验证';
    });
    verify.hidden = true;
    void net.emit('getProfile').then(profile => {
      currentEmail = profile.email;
      code.refresh();
      showEmail(currentEmail);
      details.hidden = !currentEmail;
      state.textContent = profile.emailVerified ? '邮箱已验证，可用于找回密码' : '验证邮箱后，可用验证码找回密码';
      verify.hidden = !!profile.emailVerified;
      switchProof.hidden = !profile.emailVerified;
    }).catch(error => { state.textContent = error.message; });
    nodes.push(state, verify, details);
  }

  return el('section', { class: 'card glass col account-settings' }, [
    el('h2', { class: 'security-heading' }, '账号安全'),
    ...nodes,
    el('details', { class: 'account-password' }, [el('summary', {}, '修改密码'), change]),
  ]);
}
