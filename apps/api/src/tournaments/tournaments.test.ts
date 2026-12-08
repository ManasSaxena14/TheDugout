import { describe, expect, it } from 'vitest';
import { bracketOrder, drawFixtures, knockout, roundRobin } from './fixtures.js';
import { checkNext, effectiveEvents, lifecycleOf } from './match-lifecycle.js';
import { ballsFromOvers, cricketScore, oversFromBalls, type SideScore } from '@thedugout/shared';
import { resultProblem } from './result-check.js';
import { standings, tableRules } from './standings.js';

const teams = (n: number) => Array.from({ length: n }, (_, i) => `t${i + 1}`);

describe('round robin', () => {
  it.each([2, 3, 4, 5, 8])('has every pair of %i teams meet once, at most once a round', (n) => {
    const matches = roundRobin(teams(n), 1);
    expect(matches).toHaveLength((n * (n - 1)) / 2);
    const pairs = new Set(
      matches.map((m) => [m.home.franchiseId, m.away.franchiseId].sort().join('-')),
    );
    expect(pairs.size).toBe(matches.length);
    for (const round of new Set(matches.map((m) => m.round))) {
      const playing = matches
        .filter((m) => m.round === round)
        .flatMap((m) => [m.home.franchiseId, m.away.franchiseId]);
      expect(new Set(playing).size).toBe(playing.length);
    }
  });

  it('plays home and away with two legs', () => {
    const matches = roundRobin(teams(4), 2);
    expect(matches).toHaveLength(12);
    const directed = new Set(matches.map((m) => `${m.home.franchiseId}>${m.away.franchiseId}`));
    expect(directed.size).toBe(12);
  });
});

describe('knockout', () => {
  it('seeds so the top two can only meet in the final', () => {
    expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });

  it('gives byes to the top seeds and ends in one final', () => {
    const matches = knockout(teams(6), 1, 1);
    // Six teams: two first-round matches, two semi-finals, a final
    expect(matches).toHaveLength(5);
    expect(matches.at(-1)?.roundLabel).toBe('Final');
    expect(matches.filter((m) => m.roundLabel.startsWith('Semi-final'))).toHaveLength(2);
    const firstRound = matches
      .filter((m) => m.round === 1)
      .flatMap((m) => [m.home.franchiseId, m.away.franchiseId]);
    expect(firstRound).not.toContain('t1');
    expect(firstRound).not.toContain('t2');
  });

  it('numbers a round only when it has more than one match', () => {
    // Three teams: the top seed has a bye, so there is one semi-final, then the final
    expect(knockout(teams(3), 1, 1).map((m) => m.roundLabel)).toEqual(['Semi-final', 'Final']);
    expect(knockout(teams(5), 1, 1).map((m) => m.roundLabel)).toEqual([
      'Quarter-final',
      'Semi-final 1',
      'Semi-final 2',
      'Final',
    ]);
  });

  it('feeds every winner into a later match', () => {
    const matches = knockout(teams(8), 1, 1);
    expect(matches).toHaveLength(7);
    const fed = matches.flatMap((m) => [m.home.source, m.away.source]).filter(Boolean);
    expect(fed).toHaveLength(6);
  });
});

describe('league then knockout', () => {
  it('adds semi-finals and a final for the top four', () => {
    const matches = drawFixtures(teams(5), {
      format: 'league_knockout',
      legs: 1,
      playoffTeams: 4,
      length: {},
    });
    expect(matches.filter((m) => m.stage === 'league')).toHaveLength(10);
    expect(matches.filter((m) => m.stage === 'playoff').map((m) => m.roundLabel)).toEqual([
      'Semi-final 1',
      'Semi-final 2',
      'Final',
    ]);
    expect(matches.map((m) => m.number)).toEqual(matches.map((_, i) => i + 1));
  });

  it('plays a final between the top two when there are too few teams for semi-finals', () => {
    const matches = drawFixtures(teams(3), {
      format: 'league_knockout',
      legs: 1,
      playoffTeams: 4,
      length: {},
    });
    expect(matches.filter((m) => m.stage === 'playoff').map((m) => m.roundLabel)).toEqual([
      'Final',
    ]);
  });
});

describe('standings', () => {
  it('ranks by points, then wins, then the result between level teams', () => {
    const win = (homeId: string, awayId: string, winnerId: string | null) => ({
      homeId,
      awayId,
      status: 'completed' as const,
      result: { winnerId, outcome: winnerId ? ('win' as const) : ('tie' as const), summary: '' },
    });
    const table = standings(
      ['a', 'b', 'c'],
      [win('a', 'b', 'b'), win('b', 'c', 'c'), win('c', 'a', 'a')],
    );
    // All on two points; nobody is split by wins, so the draw order decides
    expect(table.map((row) => row.points)).toEqual([2, 2, 2]);
    const tied = standings(['a', 'b'], [win('a', 'b', null)]);
    expect(tied.map((row) => row.points)).toEqual([1, 1]);
    const football = standings(['a', 'b'], [win('a', 'b', 'a')], tableRules('football'));
    expect(football[0]).toMatchObject({ franchiseId: 'a', points: 3 });
  });
});

const inn = (total: number, wickets: number, balls: number): SideScore => ({
  total,
  wickets,
  balls,
});
const cricket = (homeId: string, awayId: string, home: SideScore, away: SideScore) => {
  const winnerId = home.total === away.total ? null : home.total > away.total ? homeId : awayId;
  return {
    homeId,
    awayId,
    status: 'completed' as const,
    result: {
      winnerId,
      outcome: winnerId ? ('win' as const) : ('tie' as const),
      summary: 'x',
      score: { home, away, firstId: homeId },
    },
  };
};

describe('net run rate', () => {
  const rules = tableRules('cricket', { overs: 20 });

  it('works out runs per over for less runs per over against, all out counting as 20 overs', () => {
    const table = standings(
      ['a', 'b', 'c'],
      [
        cricket('a', 'b', inn(180, 5, 120), inn(160, 8, 120)),
        // b bowled out in 16.4 overs: taken as the full 20
        cricket('b', 'c', inn(150, 10, 100), inn(151, 3, 96)),
        cricket('c', 'a', inn(140, 7, 120), inn(141, 2, 90)),
      ],
      rules,
    );
    expect(table.map((row) => row.franchiseId)).toEqual(['a', 'c', 'b']);
    const [a, c, b] = table;
    expect(a).toMatchObject({ played: 2, won: 2, points: 4, scored: 321, conceded: 300 });
    expect(a?.netRunRate).toBeCloseTo(321 / 35 - 300 / 40, 3);
    expect(b?.netRunRate).toBeCloseTo(310 / 40 - 331 / 36, 3);
    expect(c?.netRunRate).toBeCloseTo(291 / 36 - 291 / 35, 3);
    // Every run scored is a run conceded by someone
    const total = table.reduce((sum, row) => sum + row.scored - row.conceded, 0);
    expect(total).toBe(0);
  });

  it('splits teams level on points and wins by net run rate, ahead of the draw order', () => {
    // Each beats one and loses to one; c won big and lost narrowly
    const table = standings(
      ['a', 'b', 'c'],
      [
        cricket('a', 'b', inn(150, 6, 120), inn(149, 9, 120)),
        cricket('b', 'c', inn(160, 4, 120), inn(155, 5, 120)),
        cricket('c', 'a', inn(200, 3, 120), inn(120, 10, 110)),
      ],
      rules,
    );
    expect(table.map((row) => row.points)).toEqual([2, 2, 2]);
    expect(table.map((row) => row.franchiseId)).toEqual(['c', 'b', 'a']);
    const rates = table.map((row) => row.netRunRate ?? 0);
    expect([...rates].sort((x, y) => y - x)).toEqual(rates);
  });

  it('puts wins ahead of net run rate, and leaves unscored matches out of it', () => {
    const table = standings(
      ['a', 'b', 'c'],
      [
        // a beats c by plenty; b and c share a washed-out match; b beats a narrowly
        cricket('a', 'c', inn(220, 2, 120), inn(90, 10, 80)),
        {
          homeId: 'b',
          awayId: 'c',
          status: 'abandoned' as const,
          result: { winnerId: null, outcome: 'no_result' as const, summary: 'No result' },
        },
        cricket('b', 'a', inn(150, 9, 120), inn(149, 8, 120)),
      ],
      rules,
    );
    // b: one win and a no result, 3 points; a: one win, 2 points despite the better rate
    expect(table.map((row) => [row.franchiseId, row.points])).toEqual([
      ['b', 3],
      ['a', 2],
      ['c', 1],
    ]);
    expect(table.find((row) => row.franchiseId === 'b')).toMatchObject({
      played: 2,
      scored: 150,
      conceded: 149,
    });
  });

  it('has no rate for a team without a scored match', () => {
    const table = standings(
      ['a', 'b'],
      [
        {
          homeId: 'a',
          awayId: 'b',
          status: 'completed' as const,
          result: { winnerId: 'a', outcome: 'win' as const, summary: 'a won' },
        },
      ],
      rules,
    );
    expect(table.map((row) => row.netRunRate)).toEqual([null, null]);
    expect(table[0]).toMatchObject({ franchiseId: 'a', points: 2 });
  });

  it('reads and writes overs the way cricket does', () => {
    expect(ballsFromOvers('19.4')).toBe(118);
    expect(ballsFromOvers('20')).toBe(120);
    expect(ballsFromOvers('0.5')).toBe(5);
    expect(ballsFromOvers('19.6')).toBeNull();
    expect(ballsFromOvers('abc')).toBeNull();
    expect(oversFromBalls(118)).toBe('19.4');
    expect(oversFromBalls(120)).toBe('20');
    expect(cricketScore(inn(184, 6, 120))).toBe('184/6 (20)');
    expect(cricketScore(inn(176, 10, 116))).toBe('176 (19.2)');
  });
});

describe('score difference', () => {
  const goals = (homeId: string, awayId: string, home: number, away: number) => ({
    homeId,
    awayId,
    status: 'completed' as const,
    result: {
      winnerId: home === away ? null : home > away ? homeId : awayId,
      outcome: home === away ? ('draw' as const) : ('win' as const),
      summary: 'x',
      score: { home: { total: home }, away: { total: away } },
    },
  });

  it('splits football teams on goal difference, then goals scored', () => {
    const table = standings(
      ['a', 'b', 'c', 'd'],
      [goals('a', 'c', 4, 0), goals('b', 'd', 1, 0), goals('d', 'c', 3, 3), goals('a', 'b', 0, 0)],
      tableRules('football'),
    );
    expect(table.map((row) => [row.franchiseId, row.points])).toEqual([
      ['a', 4],
      ['b', 4],
      ['d', 1],
      ['c', 1],
    ]);
    // c and d level on points and difference (-4 v -1): d is ahead
    expect(table.find((row) => row.franchiseId === 'c')).toMatchObject({ scored: 3, conceded: 7 });
    expect(table.every((row) => row.netRunRate === null)).toBe(true);
  });
});

describe('real-life league rules', () => {
  const scored = (homeId: string, awayId: string, home: number, away: number, draw = 'draw') => ({
    homeId,
    awayId,
    status: 'completed' as const,
    result: {
      winnerId: home === away ? null : home > away ? homeId : awayId,
      outcome: home === away ? (draw as 'draw' | 'tie') : ('win' as const),
      summary: 'x',
      score: { home: { total: home }, away: { total: away } },
    },
  });

  it('gives kabaddi five for a win, three for a tie and one for losing by seven or fewer', () => {
    const table = standings(
      ['a', 'b', 'c'],
      [
        scored('a', 'b', 40, 33, 'tie'), // b loses by 7: a bonus point
        scored('b', 'c', 30, 22, 'tie'), // c loses by 8: nothing
        scored('c', 'a', 28, 28, 'tie'),
      ],
      tableRules('kabaddi'),
    );
    const by = new Map(table.map((row) => [row.franchiseId, row]));
    expect(by.get('a')).toMatchObject({ points: 8, won: 1, shared: 1, bonus: 0 });
    expect(by.get('b')).toMatchObject({ points: 6, won: 1, lost: 1, bonus: 1 });
    expect(by.get('c')).toMatchObject({ points: 3, lost: 1, shared: 1, bonus: 0 });
    expect(table.map((row) => row.franchiseId)).toEqual(['a', 'b', 'c']);
  });

  it('splits kabaddi teams level on points by score difference', () => {
    const table = standings(
      ['a', 'b', 'c', 'd'],
      [scored('a', 'c', 45, 20, 'tie'), scored('b', 'd', 31, 30, 'tie')],
      tableRules('kabaddi'),
    );
    expect(table.map((row) => [row.franchiseId, row.points])).toEqual([
      ['a', 5],
      ['b', 5],
      ['d', 1],
      ['c', 0],
    ]);
  });

  it('goes to goals scored, then the meeting between them, in football', () => {
    // a and b: same points and goal difference, a scored more
    const goalsFor = standings(
      ['b', 'a', 'c'],
      [scored('a', 'c', 3, 2), scored('b', 'c', 1, 0)],
      tableRules('football'),
    );
    expect(goalsFor.map((row) => row.franchiseId)).toEqual(['a', 'b', 'c']);
    // a and b both finish on 3 points, 2 scored, 2 conceded; b beat a, so b goes above
    const meeting = standings(
      ['a', 'b', 'c', 'd'],
      [scored('a', 'c', 2, 1), scored('b', 'a', 1, 0), scored('d', 'b', 2, 1)],
      tableRules('football'),
    );
    expect(meeting.map((row) => row.franchiseId)).toEqual(['d', 'b', 'a', 'c']);
    expect(meeting[1]).toMatchObject({ points: 3, scored: 2, conceded: 2 });
    expect(meeting[2]).toMatchObject({ points: 3, scored: 2, conceded: 2 });
  });

  it('keeps the last five results as the form guide, oldest first', () => {
    const results = [
      scored('a', 'b', 1, 0),
      scored('a', 'b', 0, 0),
      scored('a', 'b', 0, 2),
      scored('a', 'b', 3, 1),
      scored('a', 'b', 1, 1),
      scored('a', 'b', 2, 0),
    ];
    const table = standings(
      ['a', 'b'],
      [
        ...results,
        {
          homeId: 'a',
          awayId: 'b',
          status: 'abandoned' as const,
          result: { winnerId: null, outcome: 'no_result' as const, summary: 'No result' },
        },
      ],
      tableRules('football'),
    );
    const a = table.find((row) => row.franchiseId === 'a')!;
    expect(a.form).toEqual(['L', 'W', 'S', 'W', 'N']);
    expect(a).toMatchObject({ played: 7, noResult: 1, shared: 3 });
    expect(table.find((row) => row.franchiseId === 'b')!.form).toEqual(['W', 'L', 'S', 'L', 'N']);
  });
});

describe('result check', () => {
  const ctx = { homeId: 'h', awayId: 'a', knockout: false, sport: 'cricket' as const, overs: 20 };
  const result = (score: Record<string, unknown>, winnerId: string | null = 'h') => ({
    outcome: winnerId ? 'win' : 'tie',
    winnerId,
    summary: 'done',
    score,
  });

  it('takes a result without a score, and one whose score agrees with it', () => {
    expect(resultProblem({ outcome: 'win', winnerId: 'h', summary: 'h won' }, ctx)).toBeNull();
    expect(
      resultProblem(result({ home: inn(180, 5, 120), away: inn(170, 9, 120), firstId: 'h' }), ctx),
    ).toBeNull();
    // Chased down in 18.2 overs
    expect(
      resultProblem(
        result({ home: inn(150, 10, 110), away: inn(151, 4, 110), firstId: 'h' }, 'a'),
        ctx,
      ),
    ).toBeNull();
  });

  it.each([
    [{ home: inn(160, 5, 120), away: inn(170, 9, 120), firstId: 'h' }, 'higher score'],
    [{ home: inn(160, 11, 120), away: inn(150, 9, 120), firstId: 'h' }, 'Wickets'],
    [{ home: inn(160, 5, 121), away: inn(150, 9, 120), firstId: 'h' }, 'Overs'],
    [{ home: inn(160, 5, 120), away: inn(150, 9, 0), firstId: 'h' }, 'Overs'],
    [{ home: inn(160, 5, 120), away: inn(150, 9, 120) }, 'batted first'],
    [{ home: inn(160, 5, 120), away: inn(-1, 9, 120), firstId: 'h' }, 'both teams'],
    [{ home: inn(160, 10, 100), away: inn(150, 10, 100), firstId: 'a' }, 'bowled out'],
  ])('refuses a score that does not add up (%#)', (score, message) => {
    expect(resultProblem(result(score), ctx)).toContain(message);
  });

  it('needs level scores for a tie, and a winner on level scores only in a knockout', () => {
    const level = { home: inn(150, 8, 120), away: inn(150, 9, 120), firstId: 'h' };
    expect(resultProblem(result(level, null), ctx)).toBeNull();
    expect(resultProblem(result(level), ctx)).toContain('tie or a draw');
    // A super over decides it
    expect(resultProblem(result(level), { ...ctx, knockout: true })).toBeNull();
    expect(resultProblem(result({ ...level, home: inn(151, 8, 120) }, null), ctx)).toContain(
      'level',
    );
  });

  it('settles level knockouts the way each sport does', () => {
    const football = { ...ctx, sport: 'football' as const, overs: null, knockout: true };
    const level = { home: { total: 1 }, away: { total: 1 } };
    expect(resultProblem(result(level), football)).toContain('penalty shootout');
    expect(
      resultProblem(result({ ...level, shootout: { home: 5, away: 4 } }), football),
    ).toBeNull();
    expect(resultProblem(result({ ...level, shootout: { home: 3, away: 4 } }), football)).toContain(
      'won the shootout',
    );
    // No shootout in the league, nor after a match that was not level
    expect(
      resultProblem(result({ ...level, shootout: { home: 5, away: 4 } }), {
        ...football,
        knockout: false,
      }),
    ).toContain('only settles a knockout');
    expect(
      resultProblem(
        result({ home: { total: 2 }, away: { total: 1 }, shootout: { home: 5, away: 4 } }),
        football,
      ),
    ).toContain('only settles a knockout');
    expect(resultProblem(result(level), { ...football, sport: 'kabaddi' })).toContain(
      'tie-breaker',
    );
    expect(
      resultProblem(result(level, null), { ...football, sport: 'basketball', knockout: false }),
    ).toContain('overtime');
  });

  it('keeps scores to the sports that have them', () => {
    const goals = { home: { total: 2 }, away: { total: 1 } };
    const football = { ...ctx, sport: 'football' as const, overs: null };
    expect(resultProblem(result(goals), football)).toBeNull();
    expect(resultProblem(result(goals, 'a'), football)).toContain('higher score');
    expect(resultProblem(result(goals), { ...football, sport: 'wrestling' })).toContain(
      'winner, not a score',
    );
    expect(
      resultProblem({ outcome: 'no_result', winnerId: null, summary: 'x', score: goals }, football),
    ).toContain('no result');
  });
});

describe('match lifecycle', () => {
  const ev = (seq: number, type: string, payload: Record<string, unknown> = {}) => ({
    seq,
    type,
    payload,
  });

  it('undo takes back the latest event still in force', () => {
    const events = [
      ev(1, 'match_started'),
      ev(2, 'match_ended', { outcome: 'win' }),
      ev(3, 'undo'),
      ev(4, 'undo'),
    ];
    expect(effectiveEvents(events)).toEqual([]);
    expect(lifecycleOf(events).status).toBe('scheduled');
    expect(lifecycleOf(events.slice(0, 3)).status).toBe('live');
  });

  it('refuses events out of order', () => {
    expect(checkNext([], 'match_ended')).toMatchObject({ ok: false });
    expect(checkNext([], 'undo')).toMatchObject({ ok: false });
    expect(checkNext([ev(1, 'match_started')], 'match_started')).toMatchObject({ ok: false });
    const over = [ev(1, 'match_started'), ev(2, 'match_ended', { outcome: 'win' })];
    expect(checkNext(over, 'match_abandoned')).toMatchObject({ ok: false });
    expect(checkNext(over, 'undo')).toMatchObject({ ok: true });
  });
});
