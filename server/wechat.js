export function wechatLoginConfig(env = process.env) {
  const appId = env.WECHAT_APP_ID?.trim();
  const secret = env.WECHAT_APP_SECRET?.trim();
  if (!appId && !secret) return null;
  if (!/^wx[a-f\d]{16}$/.test(appId || '') || !secret) {
    throw new Error('请同时配置有效的 WECHAT_APP_ID 和 WECHAT_APP_SECRET');
  }
  return { appId, secret };
}

export function createWeChatCodeExchange(config, fetchCode = fetch) {
  if (!config) return null;
  return async code => {
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.search = new URLSearchParams({
      appid: config.appId, secret: config.secret, js_code: code, grant_type: 'authorization_code',
    });
    try {
      const response = await fetchCode(url, { signal: AbortSignal.timeout(5000), redirect: 'error' });
      if (!response.ok) return { error: '微信登录暂时不可用，请稍后再试' };
      const { openid, errcode } = await response.json();
      if (errcode === 40029 || errcode === 40163) return { error: '微信登录凭证已失效，请重新点击登录' };
      if (errcode || typeof openid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(openid)) {
        return { error: '微信登录暂时不可用，请稍后再试' };
      }
      return { openId: openid };
    } catch {
      return { error: '微信登录暂时不可用，请稍后再试' };
    }
  };
}
