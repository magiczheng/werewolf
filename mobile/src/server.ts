export const serverOrigin = (import.meta.env.VITE_WW_SERVER || (import.meta.env.DEV ? 'http://127.0.0.1:3000' : '')).replace(/\/$/, '');

export function avatarUrl(key?: string | null) {
  return key && /^[0-9a-f]{32}$/.test(key) ? serverOrigin + '/api/avatars/' + key : '';
}
