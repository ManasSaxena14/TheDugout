import {
  ALL_OUT,
  type FormMark,
  type MatchLength,
  type MatchResult,
  type MatchStatus,
  type SideScore,
  type Sport,
  type StandingRow,
} from '@thedugout/shared';

export interface PlayedMatch {
  homeId: string | null;
  awayId: string | null;
  status: MatchStatus;
  result: MatchResult | null;
}

export interface TableRules {
  win: number;
  // A tie, a draw or no result
  shared: number;
  // Kabaddi: a point for losing by this margin or less
  closeLoss: { within: number; points: number } | null;
  // Cricket: overs a side, so level teams are split by wins, then net run rate. Otherwise null,
  // and they are split by score difference, then the score itself.
  overs: number | null;
}

// The points each sport's leagues give in real life:
// football: three for a win, one for a draw
// kabaddi: five for a win, three for a tie, one for losing by seven points or fewer
// cricket and the rest: two for a win, one for a tie or no result
export function tableRules(sport: Sport, length: MatchLength = {}): TableRules {
  if (sport === 'football') return { win: 3, shared: 1, closeLoss: null, overs: null };
  if (sport === 'kabaddi') {
    return { win: 5, shared: 3, closeLoss: { within: 7, points: 1 }, overs: null };
  }
  return {
    win: 2,
    shared: 1,
    closeLoss: null,
    overs: sport === 'cricket' ? (length.overs ?? 20) : null,
  };
}

interface Tally extends StandingRow {
  runsFor: number;
  oversFaced: number;
  runsAgainst: number;
  oversBowled: number;
}

const FORM_LENGTH = 5;

// The league table from finished matches, given in the order they were played.
//
// Level on points, cricket goes to wins, then net run rate. Football, kabaddi and basketball go
// to score difference (goal difference in football), then the score itself. After that, the
// result between the two teams, then the order they were drawn in.
//
// Net run rate is worked out the usual way: a side bowled out is taken to have faced its full
// overs. A match with no score (abandoned, or recorded before scores were kept) counts for
// points only.
export function standings(
  teams: readonly string[],
  played: readonly PlayedMatch[],
  rules: TableRules = { win: 2, shared: 1, closeLoss: null, overs: null },
): StandingRow[] {
  const rows = new Map<string, Tally>(
    teams.map((id) => [
      id,
      {
        franchiseId: id,
        played: 0,
        won: 0,
        lost: 0,
        shared: 0,
        points: 0,
        scored: 0,
        conceded: 0,
        netRunRate: null,
        noResult: 0,
        bonus: 0,
        form: [],
        runsFor: 0,
        oversFaced: 0,
        runsAgainst: 0,
        oversBowled: 0,
      },
    ]),
  );
  const beat = new Set<string>();
  const overs = (side: SideScore) =>
    rules.overs !== null && (side.wickets ?? 0) >= ALL_OUT ? rules.overs : (side.balls ?? 0) / 6;
  const mark = (row: Tally, value: FormMark) => {
    row.form = [...row.form, value].slice(-FORM_LENGTH);
  };

  for (const match of played) {
    if (match.status !== 'completed' && match.status !== 'abandoned') continue;
    const home = match.homeId ? rows.get(match.homeId) : undefined;
    const away = match.awayId ? rows.get(match.awayId) : undefined;
    if (!home || !away || home === away) continue;
    home.played += 1;
    away.played += 1;
    const score = match.status === 'completed' ? match.result?.score : undefined;
    const winner = match.result?.outcome === 'win' ? match.result.winnerId : null;
    if (winner === home.franchiseId || winner === away.franchiseId) {
      const [won, lost] = winner === home.franchiseId ? [home, away] : [away, home];
      won.won += 1;
      won.points += rules.win;
      lost.lost += 1;
      mark(won, 'W');
      mark(lost, 'L');
      beat.add(`${won.franchiseId}>${lost.franchiseId}`);
      if (rules.closeLoss && score) {
        const margin = Math.abs(score.home.total - score.away.total);
        if (margin <= rules.closeLoss.within) {
          lost.bonus += rules.closeLoss.points;
          lost.points += rules.closeLoss.points;
        }
      }
    } else {
      home.shared += 1;
      away.shared += 1;
      home.points += rules.shared;
      away.points += rules.shared;
      const none = match.status === 'abandoned' || match.result?.outcome === 'no_result';
      if (none) {
        home.noResult += 1;
        away.noResult += 1;
      }
      mark(home, none ? 'N' : 'S');
      mark(away, none ? 'N' : 'S');
    }

    if (!score) continue;
    for (const [side, mine, theirs] of [
      [home, score.home, score.away],
      [away, score.away, score.home],
    ] as const) {
      side.scored += mine.total;
      side.conceded += theirs.total;
      if (rules.overs !== null) {
        side.runsFor += mine.total;
        side.oversFaced += overs(mine);
        side.runsAgainst += theirs.total;
        side.oversBowled += overs(theirs);
      }
    }
  }

  const table = [...rows.values()].map(
    ({ runsFor, oversFaced, runsAgainst, oversBowled, ...row }): StandingRow => ({
      ...row,
      netRunRate:
        oversFaced > 0 && oversBowled > 0
          ? round(runsFor / oversFaced - runsAgainst / oversBowled)
          : null,
    }),
  );
  const order = new Map(teams.map((id, index) => [id, index]));
  const headToHead = (a: StandingRow, b: StandingRow) =>
    Number(beat.has(`${b.franchiseId}>${a.franchiseId}`)) -
    Number(beat.has(`${a.franchiseId}>${b.franchiseId}`));
  const finer =
    rules.overs !== null
      ? (a: StandingRow, b: StandingRow) =>
          b.won - a.won || (b.netRunRate ?? 0) - (a.netRunRate ?? 0)
      : (a: StandingRow, b: StandingRow) =>
          b.scored - b.conceded - (a.scored - a.conceded) || b.scored - a.scored;
  return table.sort(
    (a, b) =>
      b.points - a.points ||
      finer(a, b) ||
      headToHead(a, b) ||
      (order.get(a.franchiseId) ?? 0) - (order.get(b.franchiseId) ?? 0),
  );
}

// Three places, as the table shows it, so two teams that read the same are ranked the same
const round = (value: number) => Math.round(value * 1000) / 1000 || 0;
