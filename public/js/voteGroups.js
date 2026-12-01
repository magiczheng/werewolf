// Vote names are recorded at the end of each round so later name or seat changes
// do not change the replay in either client.
/**
 * @param {{namesBySeat?: Record<number, string>, ballots: {seat: number, target: number, weight: number}[]}} round
 * @param {{seat: number, name: string|null}[]} [players]
 */
export function groupBallots(round, players = []) {
  const names = round.namesBySeat ?? Object.fromEntries(players.map(player => [player.seat, player.name]));
  const nameAt = seat => names[seat] || '未知玩家';
  /** @type {Map<number, {voters: typeof round.ballots, total: number}>} */
  const groups = new Map();
  for (const ballot of round.ballots) {
    const target = ballot.target || 0;
    if (!groups.has(target)) groups.set(target, { voters: [], total: 0 });
    const group = groups.get(target);
    group.voters.push(ballot);
    group.total += ballot.weight;
  }
  return [...groups]
    .sort(([a, first], [b, second]) => Number(!a) - Number(!b) || second.total - first.total || a - b)
    .map(([seat, group]) => ({
      seat,
      name: seat ? nameAt(seat) : '弃票',
      total: group.total,
      voters: group.voters.sort((a, b) => a.seat - b.seat)
        .map(ballot => ({ seat: ballot.seat, name: nameAt(ballot.seat), weight: ballot.weight })),
    }));
}
