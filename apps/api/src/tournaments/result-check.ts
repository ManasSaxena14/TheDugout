import {
  ALL_OUT,
  hasScore,
  hasShootout,
  type MatchResult,
  type SideScore,
  type Sport,
} from '@thedugout/shared';

export interface ResultContext {
  homeId: string;
  awayId: string;
  knockout: boolean;
  sport: Sport;
  // Cricket: overs a side
  overs: number | null;
}

const count = (value: unknown, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

// What is wrong with a result the scorer sent, or null if it can be recorded. A knockout must
// have a winner; a league match may be shared. A score, when there is one, has to agree with
// the result: the winner scored at least as much, and a tie or draw is level.
export function resultProblem(payload: Record<string, unknown>, ctx: ResultContext): string | null {
  const result = payload as Partial<MatchResult>;
  const sides = [ctx.homeId, ctx.awayId];
  if (!result.outcome || !['win', 'tie', 'draw', 'no_result'].includes(result.outcome)) {
    return 'Say how the match ended';
  }
  if (result.outcome === 'win' && (!result.winnerId || !sides.includes(result.winnerId))) {
    return 'The winner must be one of the two teams';
  }
  if (result.outcome !== 'win' && result.winnerId) return 'Only a win has a winner';
  if (ctx.knockout && result.outcome !== 'win') return 'A knockout match needs a winner';
  if (
    typeof result.summary !== 'string' ||
    result.summary.trim().length === 0 ||
    result.summary.length > 160
  ) {
    return 'Add a short summary of the result';
  }

  const score = result.score;
  if (score === undefined) return null;
  if (!hasScore(ctx.sport)) return 'This sport records a winner, not a score';
  if (result.outcome === 'no_result') return 'A match with no result has no score';
  if (typeof score !== 'object' || score === null) return 'The score is not readable';
  const { home, away } = score as { home?: SideScore; away?: SideScore };
  if (!home || !away || !count(home.total, 999) || !count(away.total, 999)) {
    return 'Enter a score for both teams';
  }

  if (ctx.overs !== null) {
    const balls = ctx.overs * 6;
    for (const side of [home, away]) {
      if (!count(side.wickets, ALL_OUT)) return 'Wickets go from 0 to 10';
      if (!count(side.balls, balls) || side.balls === 0) {
        return `Overs go up to ${ctx.overs}`;
      }
    }
    if (!score.firstId || !sides.includes(score.firstId)) return 'Say which team batted first';
  }

  const [mine, theirs] =
    result.winnerId === ctx.awayId ? [away.total, home.total] : [home.total, away.total];
  if (ctx.sport === 'basketball' && home.total === away.total) {
    return 'Basketball plays overtime until someone wins. Enter the score after overtime.';
  }
  const shootout = score.shootout;
  if (shootout === undefined && ctx.knockout && hasShootout(ctx.sport) && mine === theirs) {
    return ctx.sport === 'football'
      ? 'Level at full time: enter the penalty shootout'
      : 'Level at full time: enter the tie-breaker score';
  }
  if (shootout !== undefined) {
    if (!hasShootout(ctx.sport)) return 'Only football and kabaddi have a shootout';
    if (!ctx.knockout || home.total !== away.total) {
      return 'A shootout only settles a knockout that is level';
    }
    if (!count(shootout.home, 99) || !count(shootout.away, 99)) {
      return 'Enter the shootout score for both teams';
    }
    const [ours, others] =
      result.winnerId === ctx.awayId
        ? [shootout.away, shootout.home]
        : [shootout.home, shootout.away];
    if (ours <= others) return 'The winner has to have won the shootout';
  }
  if (result.outcome !== 'win') {
    return mine === theirs ? null : 'A tie or a draw needs the scores level';
  }
  if (mine < theirs) return 'The winner has to have the higher score';
  // Level scores and still a winner: a super over or a shootout, which only a knockout needs
  if (mine === theirs && !ctx.knockout) return 'Level scores in the league are a tie or a draw';
  if (ctx.overs !== null && mine > theirs) {
    const chasing = score.firstId === result.winnerId ? null : result.winnerId;
    const chaser = chasing === ctx.homeId ? home : chasing === ctx.awayId ? away : null;
    if (chaser && (chaser.wickets ?? 0) >= ALL_OUT) {
      return 'A side bowled out while chasing cannot have won';
    }
  }
  return null;
}
