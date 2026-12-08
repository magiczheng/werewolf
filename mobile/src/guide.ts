export const guideTitles = {
  demo: '狼人杀投票试玩',
  roles: '狼人杀角色图鉴',
  rules: '狼人杀玩法说明',
};

export type Guide = keyof typeof guideTitles;

export function guidePath(topic: Guide) {
  return '/pages/guide/index?topic=' + topic;
}
