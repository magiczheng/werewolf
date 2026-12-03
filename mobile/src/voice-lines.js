export const lines = {
  test: '这里是月夜俱乐部。天黑了，请闭眼。',
  start: '游戏开始，请查看并确认自己的身份',
  dark: '天黑请闭眼',
  guardOpen: '守卫请睁眼，请选择今晚守护的对象',
  wolfOpen: '狼人请睁眼，请选择今晚击杀的对象',
  witchOpen: '女巫请睁眼',
  seerOpen: '预言家请睁眼，请选择查验的对象',
  guardClose: '守卫请闭眼',
  wolfClose: '狼人请闭眼',
  witchClose: '女巫请闭眼',
  seerClose: '预言家请闭眼',
  dawn: '天亮了',
  sheriffStart: '警长竞选开始，请选择是否上警',
  candidateSpeech: '警上候选人依次发言',
  sheriffVote: '警下玩家请投票选出警长',
  sheriffTie: '警长竞选平票，请重新投票',
  discussion: '请开始自由发言，讨论后投票放逐',
  exileVote: '请投票放逐一名玩家',
  exileTie: '放逐投票平票，请重新投票',
  lastWords: '请发表遗言',
  hunter: '猎人请选择是否开枪',
  handoff: '请移交警徽',
  delayedDeaths: '首日先进行警长竞选，竞选结束后公布昨夜死讯',
  safeNight: '昨夜是平安夜',
  noSheriff: '无人当选警长，本局无警长',
  noExile: '本轮无人出局',
  noHunter: '猎人选择不开枪',
  noBadge: '警徽已撕毁，本局无警长',
  wolvesWin: '狼人阵营获胜',
  goodWin: '好人阵营获胜',
  campaign: '开始竞选发言',
  speak: '开始白天发言',
  endSpeak: '已结束白天发言',
  elected: '当选警长',
  death: '在昨夜死亡',
  exiled: '被放逐',
  idiot: '翻牌免死，失去投票权',
  blast: '狼人自爆，当天白天结束',
  whiteBlast: '白狼王自爆并带走一名玩家，请查看座位图',
  hunterShot: '猎人开枪，请查看座位图',
  badgePass: '警徽已移交',
  badgeLost: '警徽作废',
  hostChanged: '房主已移交',
  offline: '离线操作已按本阶段规则处理',
};

const exact = new Map(Object.entries(lines).filter(([key]) => key !== 'test').map(([key, text]) => [text, key]));
const seatSuffix = {
  '开始竞选发言': 'campaign',
  '开始白天发言': 'speak',
  '已结束白天发言': 'endSpeak',
  '当选警长': 'elected',
  '在昨夜死亡': 'death',
  '被放逐': 'exiled',
  '翻牌免死，失去投票权': 'idiot',
  '发表遗言': 'lastWords',
  '请移交警徽': 'handoff',
  '狼人自爆，当天白天结束': 'blast',
};

/** Only match server announcements. Nicknames are shown in the text panel. */
export function announcementClips(text) {
  const key = exact.get(text);
  if (key) return [key];
  const seat = /（(1[0-6]|[1-9])号） ([^（）]+)$/.exec(text);
  if (seat && Object.hasOwn(seatSuffix, seat[2])) return ['seat' + seat[1], seatSuffix[seat[2]]];
  if (/^第 \d+ 天，天亮了$/.test(text)) return ['dawn'];
  if (/^(?:🎉 |法官裁定：)?好人阵营获胜[！!]?$/.test(text)) return ['goodWin'];
  if (/^(?:🐺 |法官裁定：)?狼人阵营获胜[！!]?$/.test(text)) return ['wolvesWin'];
  if (/^(?:投票无人被放逐|PK 无人出局|PK 仍平票)/.test(text)) return ['noExile'];
  if (text.endsWith('平票，进入 PK')) return ['exileTie'];
  if (/^白狼王 .+ 自爆，带走 .+，当天白天结束$/.test(text)) return ['whiteBlast'];
  if (/^猎人 .+ 开枪，带走 .+$/.test(text)) return ['hunterShot'];
  if (/^猎人 .+ 选择不开枪$/.test(text)) return ['noHunter'];
  if (/^警长 .+ 将警徽移交给 .+$/.test(text)) return ['badgePass'];
  if (/^警长 .+ 撕毁警徽$/.test(text)) return ['noBadge'];
  if (/^警长 .+ 未移交，警徽作废$/.test(text)) return ['badgeLost'];
  if (text.startsWith('房主已移交给 ')) return ['hostChanged'];
  if (/^(?:管理员|房主)确认：(?:本阶段离线操作|离线成员)/.test(text)) return ['offline'];
  return [];
}
