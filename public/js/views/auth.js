// 未登录时的首页：登录 / 注册
import { el, setPending, toast } from '../ui.js';
import { net, session, setPlayerName } from '../net.js';
import { atmosphere, versionBadge } from '../components/atmosphere.js';
import { emailCodeField } from '../components/emailCode.js';

let mode = 'login';
const emailVerification = !!window.__WW_EMAIL_VERIFICATION__;

// 测试账号：由服务端在 SEED_ACCOUNTS 开启时注入；普通部署下为 null，界面不受影响。
const testLogin = (() => {
  try {
    return (typeof window !== 'undefined' && window.__WW_TEST_LOGIN__) || null;
  } catch (_e) { return null; }
})();

export function renderAuth(root, onDone) {
  const needsCode = emailVerification && mode !== 'login';
  const reset = mode === 'reset';
  const emailInput = el('input', {
    class: 'input', type: 'email', placeholder: 'you@example.com',
    autocomplete: 'username', inputmode: 'email', draftKey: 'auth-email', id: 'auth-email', maxlength: 254, required: true,
  });
  const passInput = el('input', {
    class: 'input', type: 'password', placeholder: '至少 6 位',
    autocomplete: mode === 'login' ? 'current-password' : 'new-password', id: 'auth-password', required: true, maxlength: 128,
  });
  const confirm = el('input', {
    class: 'input', type: 'password', autocomplete: 'new-password', id: 'auth-confirm', required: true, maxlength: 128,
    placeholder: '再输入一次新密码',
  });
  const code = needsCode && emailCodeField('auth-code', {
    purpose: mode, address: () => emailInput.value,
    request: () => {
      if (!emailInput.reportValidity()) throw new Error('请输入有效邮箱地址');
      return net.emit('requestEmailCode', { email: emailInput.value.trim(), purpose: mode });
    },
  });
  if (code) emailInput.addEventListener('input', code.refresh);
  const nameInput = el('input', {
    class: 'input', type: 'text', placeholder: '留空将自动生成昵称', maxlength: 12, draftKey: 'auth-name', id: 'auth-name',
  });

  let busy = false;
  async function submit() {
    if (busy) return;
    const email = emailInput.value.trim();
    const password = passInput.value;
    if (!email || !password) return toast('请输入邮箱和密码', true);
    if (mode !== 'login' && password.length < 6) return toast('密码至少需要 6 位', true);
    if (reset && password !== confirm.value) return toast('两次密码不一致', true);
    busy = true;
    setPending(btn, true);
    try {
      if (reset) {
        await net.emit('resetPassword', { email, password, code: code.input.value.trim() });
        mode = 'login';
        toast('密码已重置，请使用新密码登录');
        onDone();
        return;
      }
      if (mode === 'login') await net.login(email, password);
      else await net.register(email, password, nameInput.value.trim(), code ? code.input.value.trim() : undefined);
      setPlayerName(session().name || '');
      toast(`欢迎，${session().name || email}`);
      onDone();
    } catch (e) {
      toast(e.message, true);
    } finally {
      busy = false;
      setPending(btn, false);
    }
  }

  const fields = [
    el('div', { class: 'field' }, [el('label', { for: 'auth-email' }, '邮箱地址'), emailInput]),
    code ? code.field : null,
    el('div', { class: 'field' }, [el('label', { for: 'auth-password' }, reset ? '新密码' : '密码'), passInput]),
    reset ? el('div', { class: 'field' }, [el('label', { for: 'auth-confirm' }, '确认新密码'), confirm]) : null,
    mode === 'register'
      ? el('div', { class: 'field' }, [el('label', { for: 'auth-name' }, '昵称（可选）'), nameInput])
      : null,
  ];

  // 回车提交：整个表单监听 submit，移动端键盘「前往」也能直接提交
  const btn = el('button', { class: 'btn-primary btn-big', type: 'submit' },
    mode === 'login' ? '登录' : reset ? '重置密码' : '创建账号');

  // 测试账号一键登录：只为省去开 8 个标签页时手打 8 次邮箱密码
  async function quickLogin(email) {
    if (busy) return;
    emailInput.value = email;
    passInput.value = testLogin.password;
    await submit();
  }

  const testRow = mode === 'login' && testLogin && testLogin.accounts.length
    ? el('div', { class: 'test-login' }, [
      el('div', { class: 'test-login-label' }, '测试账号一键登录'),
      el('div', { class: 'test-login-row' }, testLogin.accounts.map((email) => el('button', {
        class: 'test-chip', type: 'button', title: `${email} / ${testLogin.password}`,
        click: () => quickLogin(email),
      }, email.split('@')[0]))),
    ])
    : null;

  const form = el('form', {
    class: 'card glass col auth-card',
    submit: (e) => { e.preventDefault(); submit(); },
  }, [
    ...fields,
    btn,
  ]);

  root.appendChild(el('div', { class: 'view auth-view view-enter' }, [
    atmosphere(),
    el('section', { class: 'auth-content' }, [
      el('h1', { class: 'screen-title' }, mode === 'login' ? '月夜俱乐部' : reset ? '找回密码' : '注册账号'),
      form,
      el('div', { class: 'auth-actions' }, [
        el('button', { class: 'link-btn auth-switch', type: 'button', click: () => {
          if (busy) return;
          mode = mode === 'login' ? 'register' : 'login';
          onDone();
        } }, mode === 'login' ? '注册账号' : '返回登录'),
        emailVerification && mode === 'login' && el('button', { class: 'link-btn auth-switch', type: 'button', click: () => {
          if (busy) return;
          mode = 'reset';
          onDone();
        } }, '忘记密码'),
      ]),
      testRow,
      versionBadge(),
    ]),
  ]));
}

export function resetAuthMode() { mode = 'login'; }
