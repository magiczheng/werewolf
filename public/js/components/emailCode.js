import { el } from '../ui.js';

export function emailCodeField(id, request) {
  const input = el('input', {
    id, class: 'input', type: 'text', inputmode: 'numeric',
    autocomplete: 'one-time-code', maxlength: 6, pattern: '[0-9]{6}', required: true,
    placeholder: '6 位验证码',
  });
  const status = el('p', { class: 'hint email-feedback', role: 'status', hidden: true });
  const send = el('button', {
    class: 'btn-ghost', type: 'button', click: async () => {
      status.hidden = false;
      status.textContent = '正在发送验证码…';
      try {
        const result = await request();
        status.textContent = result.message;
        send.textContent = '重新发送';
      } catch (error) {
        status.textContent = error.message;
      }
    },
  }, '发送验证码');
  const field = el('div', { class: 'field' }, [
    el('label', { for: id }, '邮箱验证码'),
    el('div', { class: 'email-code-row' }, [input, send]),
    status,
  ]);
  return { field, input };
}
