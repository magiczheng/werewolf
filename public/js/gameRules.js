// Shared by the browser and engine; role limits and editable rules have one source of truth.
export const ROLE_LIMITS = { wolf: 16, villager: 16, whiteWolfKing: 1, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 1 };
export const RULE_DEFAULTS = {
  firstNightWitchSelfHeal: true, guardWitchConflict: false, sheriffBeforeDeath: true,
  sheriffVoteWeight: 1.5, killSide: true, revealOnExile: false,
};
export function summarizeBoard(roles, playerCount) {
  const keys = Object.keys(ROLE_LIMITS);
  const total = keys.reduce((sum, key) => sum + (roles[key] ?? 0), 0);
  const wolves = (roles.wolf ?? 0) + (roles.whiteWolfKing ?? 0);
  const villagers = roles.villager ?? 0;
  const valid = total === playerCount && wolves >= 1 && wolves * 2 < total &&
    keys.every(key => {
      const count = roles[key] ?? 0;
      return Number.isInteger(count) && count >= 0 && count <= ROLE_LIMITS[key];
    });
  return { total, wolves, villagers, gods: total - wolves - villagers, valid };
}
export function normalizeRules(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('规则配置无效');
  const rules = { ...RULE_DEFAULTS };
  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(rules, key)) throw new Error('存在未知规则');
    if (key === 'sheriffVoteWeight') {
      if (![1, 1.5].includes(input[key])) throw new Error('警长票权只能为 1 或 1.5');
    } else if (typeof input[key] !== 'boolean') throw new Error('规则开关必须为布尔值');
    rules[key] = input[key];
  }
  return rules;
}
