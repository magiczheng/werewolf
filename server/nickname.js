const inappropriate = /色情|裸聊|约炮|赌博|博彩|赌球|代投注|诈骗|杀你全家|操你妈|草泥马|妈的逼/iu;

export function sanitizeName(name) {
  if (typeof name !== 'string') return '';
  return Array.from(name.replace(/[\x00-\x1f<>]/g, '').trim()).slice(0, 12).join('').trimEnd();
}

export function nicknameAllowed(name) {
  const normalized = name.normalize('NFKC').replace(/[\p{P}\p{S}\p{Z}\p{Cf}\s]/gu, '');
  return !inappropriate.test(normalized);
}

export const NICKNAME_REJECTED = '昵称含有不适宜的内容，请换一个昵称';
