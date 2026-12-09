// Shared by the web and uni-app clients. Keep only resend deadlines in memory.
const deadlines = new Map();

export function deliveryKey(purpose, email, account = '') {
  return JSON.stringify([purpose, email.trim().toLowerCase(), account]);
}

export function startCooldown(key) {
  const now = Date.now();
  for (const [saved, until] of deadlines) if (until <= now) deadlines.delete(saved);
  deadlines.set(key, now + 60_000);
}

export function remainingSeconds(key) {
  return Math.max(0, Math.ceil(((deadlines.get(key) || 0) - Date.now()) / 1000));
}

export function deliveryNotice(purpose, email) {
  const address = email.trim().toLowerCase();
  const sent = purpose === 'reset' ? `如果 ${address} 已验证，验证码将发至该邮箱。` : `验证码已发至 ${address}。`;
  return sent + '请在 10 分钟内输入，未收到可查看垃圾邮件。';
}
