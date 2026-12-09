import { el } from '../ui.js';
import { deliveryKey, deliveryNotice, remainingSeconds, startCooldown } from './codeDelivery.js';

export function emailCodeField(id, { purpose, address, account, request }) {
  const input = el('input', {
    id, class: 'input', type: 'text', inputmode: 'numeric',
    autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9]{6}', required: true,
    placeholder: '6 位验证码',
  });
  const status = el('p', { class: 'hint email-feedback', role: 'status', hidden: true });
  const send = el('button', { class: 'btn-ghost', type: 'button', click: submit }, '发送验证码');
  const field = el('div', { class: 'field' }, [
    el('label', { for: id }, '邮箱验证码'), el('div', { class: 'email-code-row' }, [input, send]), status,
  ]);
  const key = () => deliveryKey(purpose, address(), account?.());
  let current = key();
  let pending = false;
  let timer;

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }
  function refresh() {
    clearTimeout(timer);
    if (key() !== current) {
      current = key();
      input.value = '';
      message('');
    }
    const seconds = remainingSeconds(current);
    send.disabled = pending || seconds > 0;
    send.textContent = pending ? '发送中…' : seconds ? seconds + ' 秒后重发' : '发送验证码';
    if (seconds) {
      message(deliveryNotice(purpose, address()));
      timer = setTimeout(() => { if (field.isConnected) refresh(); }, 1000);
    }
  }
  async function submit() {
    refresh();
    if (send.disabled) return;
    const target = current;
    pending = true;
    refresh();
    message('正在发送验证码…');
    try {
      await request();
      startCooldown(target);
      if (target === key()) input.value = '';
    } catch (error) {
      if (target === key()) message(error.message);
    } finally {
      pending = false;
      refresh();
    }
  }
  refresh();
  return { field, input, refresh };
}
