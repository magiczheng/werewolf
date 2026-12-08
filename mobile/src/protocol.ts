export interface AccountProfile {
  email: string | null;
  emailVerified?: boolean;
  name: string;
  gameId: string;
  wechatLinked?: boolean;
  avatarKey?: string | null;
}

export interface Session extends AccountProfile {
  token: string;
}

export interface ActionContext {
  roomCode: string;
  gameId: string;
  phaseId: string;
  actionId: string;
}

export interface RoomSettings {
  playerCount: number;
  judgeMode: boolean;
  roles: Record<string, number>;
  rules: Record<string, boolean | number>;
}

export interface Player {
  avatarKey?: string;
  seat: number;
  name: string | null;
  alive: boolean;
  connected: boolean;
  roleName: string | null;
  role?: string | null;
  isSheriff?: boolean;
  idiotFlipped?: boolean;
}

export interface VoteRound {
  day: number;
  kind: string;
  t: number;
  namesBySeat?: Record<number, string>;
  ballots: { seat: number; target: number; weight: number }[];
}

export interface Announcement { id?: number; seq?: number; day?: number; t?: number; text: string }

export interface RoomState {
  roomCode: string;
  gameId: string;
  phaseId: string;
  phase: string;
  day: number;
  gameStarted: boolean;
  gameOver: { winners: string } | null;
  settings: RoomSettings;
  host: { name: string; connected: boolean } | null;
  canClaimHost?: boolean;
  offlinePlayers?: { playerId: string; name: string; seat: number | null; disconnectedAt: number | null }[];
  waiting: { playerId: string; name: string; connected: boolean }[];
  voteHistory: VoteRound[];
  news: Announcement[];
  replay: Announcement[] | null;
  canStart: { ok?: boolean; error?: string };
  judge: { players?: { seat: number; roleName: string | null }[] } | null;
  phaseState: { candidates?: number[]; pkCandidates?: number[]; speakerSeat?: number; seat?: number };
  activity: { label: string; total: number; completed: number; seats: { seat: number; label: string; state: string }[] };
  players: Player[];
  me: {
    name: string;
    seat: number | null;
    role: string | null;
    roleName: string | null;
    roleDesc: string | null;
    isHost: boolean;
    isJudge: boolean;
    isWolf: boolean;
    alive: boolean;
    wolfTeammates: number[];
  };
  private: {
    roleReady: boolean;
    hasVoted: boolean;
    myVote: number;
    canVote: boolean;
    sheriffCanVote: boolean;
    sheriffHasVoted: boolean;
    sheriffMyVote: number | null;
    canDeclare: boolean;
    onPodium: boolean;
    withdrawn: boolean;
    canEndPhase: boolean;
    canEndSpeech: boolean;
    canShoot: boolean;
    canBlast: boolean;
    blastTakesVictim: boolean;
    wolfVote: number | null;
    wolfConfirmed?: string;
    wolfRevote?: boolean;
    guardActed: boolean;
    guardLastTarget: number | null;
    seerHistory: { seat: number; camp: string }[];
    seerResult: { seat: number; camp: string } | null;
    witch: { healLeft: boolean; poisonLeft: boolean; killTarget: number | null; actedTonight: boolean; canSelfHeal: boolean } | null;
  };
}

export function inviteCode(input: string) {
  const value = input.trim().toUpperCase();
  return (/^[A-Z2-9]{6}$/.test(value) ? value : /[?&]ROOM=([A-Z2-9]{6})(?=[&#]|$)/.exec(value)?.[1]) || '';
}
