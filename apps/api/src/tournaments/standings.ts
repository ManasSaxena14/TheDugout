import type { MatchResult, MatchStatus, Sport } from '@leagueforge/shared';

export interface PlayedMatch {
  homeId: string | null;
  awayId: string | null;
  status: MatchStatus;
  result: MatchResult | null;
}

export interface Points {
  win: number;
  // A tie, a draw or no result
  shared: number;
}

// Two for a win in cricket and kabaddi, three in football; a shared result is worth one
export const pointsFor = (sport: Sport): Points =>
  sport === 'football' ? { win: 3, shared: 1 } : { win: 2, shared: 1 };

export interface StandingRow {
  franchiseId: string;
  played: number;
  won: number;
  lost: number;
  shared: number;
  points: number;
}

// The league table from finished matches. Level teams are split by wins, then by the result
// between them, then by the order they were drawn in. Each sport's scoring adds its own finer
// tie-break (net run rate, goal difference, score difference) on top.
export function standings(
  teams: readonly string[],
  played: readonly PlayedMatch[],
  points: Points = { win: 2, shared: 1 },
): StandingRow[] {
  const rows = new Map(
    teams.map((id) => [id, { franchiseId: id, played: 0, won: 0, lost: 0, shared: 0, points: 0 }]),
  );
  const beat = new Set<string>();
  for (const match of played) {
    if (match.status !== 'completed' && match.status !== 'abandoned') continue;
    const home = match.homeId ? rows.get(match.homeId) : undefined;
    const away = match.awayId ? rows.get(match.awayId) : undefined;
    if (!home || !away) continue;
    home.played += 1;
    away.played += 1;
    const winner = match.result?.outcome === 'win' ? match.result.winnerId : null;
    if (winner === home.franchiseId || winner === away.franchiseId) {
      const [won, lost] = winner === home.franchiseId ? [home, away] : [away, home];
      won.won += 1;
      won.points += points.win;
      lost.lost += 1;
      beat.add(`${won.franchiseId}>${lost.franchiseId}`);
    } else {
      home.shared += 1;
      away.shared += 1;
      home.points += points.shared;
      away.points += points.shared;
    }
  }
  const order = new Map(teams.map((id, index) => [id, index]));
  return [...rows.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.won - a.won ||
      Number(beat.has(`${b.franchiseId}>${a.franchiseId}`)) -
        Number(beat.has(`${a.franchiseId}>${b.franchiseId}`)) ||
      (order.get(a.franchiseId) ?? 0) - (order.get(b.franchiseId) ?? 0),
  );
}
