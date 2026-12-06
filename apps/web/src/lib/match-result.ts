import {
  ALL_OUT,
  ballsFromOvers,
  cricketScore,
  hasShootout,
  type MatchResult,
  type SideScore,
  type Sport,
  type StandingRow,
} from '@thedugout/shared';

// What the scorer typed for one side; cricket fills all three, the other sports only the total
export interface ScoreEntry {
  total: string;
  wickets: string;
  overs: string;
}

export const emptyEntry: ScoreEntry = { total: '', wickets: '', overs: '' };

interface Side {
  franchiseId: string;
  name: string;
}

export interface ResultInput {
  sport: Sport;
  // Cricket: overs a side
  overs: number | null;
  knockout: boolean;
  home: Side;
  away: Side;
  entries: { home: ScoreEntry; away: ScoreEntry };
  // Cricket: who batted first
  firstId: string;
  // A cricket knockout on level scores: who won the super over
  decidedBy: string | null;
  // A football or kabaddi knockout on level scores: the penalty shootout or tie-breaker raids
  shootout: { home: string; away: string };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// What settles a level knockout in football and kabaddi
export const shootoutName = (sport: Sport) =>
  sport === 'football' ? 'penalty shootout' : 'tie-breaker';

function readSide(entry: ScoreEntry, overs: number | null, name: string): SideScore | string {
  const total = Number(entry.total);
  if (entry.total.trim() === '' || !Number.isInteger(total) || total < 0 || total > 999) {
    return `Enter ${name}'s score`;
  }
  if (overs === null) return { total };
  const wickets = Number(entry.wickets);
  if (entry.wickets.trim() === '' || !Number.isInteger(wickets) || wickets < 0) {
    return `Enter the wickets ${name} lost`;
  }
  if (wickets > ALL_OUT) return 'Wickets go from 0 to 10';
  const balls = ballsFromOvers(entry.overs);
  if (balls === null || balls === 0) return `Enter ${name}'s overs, like 19.4`;
  if (balls > overs * 6) return `Overs go up to ${overs}`;
  return { total, wickets, balls };
}

// The result the scores add up to, with its summary written out, or what is missing. The server
// checks the same rules, so the form only offers what will be accepted.
export function readResult(input: ResultInput): { result: MatchResult } | { problem: string } {
  const { home, away, overs, sport, knockout } = input;
  const homeScore = readSide(input.entries.home, overs, home.name);
  if (typeof homeScore === 'string') return { problem: homeScore };
  const awayScore = readSide(input.entries.away, overs, away.name);
  if (typeof awayScore === 'string') return { problem: awayScore };
  const score =
    overs === null
      ? { home: homeScore, away: awayScore }
      : { home: homeScore, away: awayScore, firstId: input.firstId };
  const line =
    overs === null
      ? `${homeScore.total}–${awayScore.total}`
      : `${cricketScore(homeScore)} v ${cricketScore(awayScore)}`;

  if (homeScore.total === awayScore.total) {
    if (sport === 'basketball') {
      return {
        problem: 'Basketball plays overtime until someone wins. Enter the score after overtime.',
      };
    }
    if (!knockout) {
      const word = sport === 'football' ? 'drawn' : 'tied';
      return {
        result: {
          outcome: sport === 'football' ? 'draw' : 'tie',
          winnerId: null,
          summary: overs === null ? `Match ${word} ${line}` : `Match ${word}`,
          score,
        },
      };
    }
    if (hasShootout(sport)) {
      const h = Number(input.shootout.home);
      const a = Number(input.shootout.away);
      const read = (value: string, n: number) =>
        value.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 99;
      if (!read(input.shootout.home, h) || !read(input.shootout.away, a)) {
        return { problem: `Level at full time. Enter the ${shootoutName(sport)} score.` };
      }
      if (h === a) return { problem: `The ${shootoutName(sport)} needs a winner` };
      const winner = h > a ? home : away;
      const [ours, others] = h > a ? [h, a] : [a, h];
      return {
        result: {
          outcome: 'win',
          winnerId: winner.franchiseId,
          summary:
            sport === 'football'
              ? `${winner.name} won ${ours}–${others} on penalties after ${line}`
              : `${winner.name} won the tie-breaker ${ours}–${others} after ${line}`,
          score: { ...score, shootout: { home: h, away: a } },
        },
      };
    }
    const winner = [home, away].find((side) => side.franchiseId === input.decidedBy);
    if (!winner) return { problem: 'Scores are level. Say who won the super over.' };
    return {
      result: {
        outcome: 'win',
        winnerId: winner.franchiseId,
        summary: `${winner.name} won the super over`,
        score,
      },
    };
  }

  const homeWon = homeScore.total > awayScore.total;
  const [winner, mine, theirs] = homeWon
    ? [home, homeScore, awayScore]
    : [away, awayScore, homeScore];
  if (overs === null) {
    return {
      result: {
        outcome: 'win',
        winnerId: winner.franchiseId,
        summary: `${winner.name} won ${mine.total}–${theirs.total}`,
        score,
      },
    };
  }
  if (winner.franchiseId === input.firstId) {
    return {
      result: {
        outcome: 'win',
        winnerId: winner.franchiseId,
        summary: `${winner.name} won by ${plural(mine.total - theirs.total, 'run')}`,
        score,
      },
    };
  }
  const wickets = mine.wickets ?? 0;
  if (wickets >= ALL_OUT) {
    return { problem: `${winner.name} were bowled out, so they cannot have chased it down` };
  }
  const left = overs * 6 - (mine.balls ?? 0);
  return {
    result: {
      outcome: 'win',
      winnerId: winner.franchiseId,
      summary: `${winner.name} won by ${plural(ALL_OUT - wickets, 'wicket')}${
        left > 0 ? ` with ${plural(left, 'ball')} left` : ''
      }`,
      score,
    },
  };
}

// One side's score as a match card shows it, with its shootout score in brackets
export const sideScore = (side: SideScore | undefined, shootout?: number) =>
  side === undefined
    ? null
    : side.balls !== undefined
      ? cricketScore(side)
      : `${side.total}${shootout !== undefined ? ` (${shootout})` : ''}`;

const signed = (value: number, places: number) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(places)}`;

// The table's last tie-break column: net run rate in cricket, the difference elsewhere
export const tieBreak = (sport: Sport, row: StandingRow) =>
  sport === 'cricket'
    ? row.netRunRate === null
      ? '–'
      : signed(row.netRunRate, 3)
    : signed(row.scored - row.conceded, 0);
