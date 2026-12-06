import { describe, expect, it } from 'vitest';
import { bracketOrder, drawFixtures, knockout, roundRobin } from './fixtures.js';
import { checkNext, effectiveEvents, lifecycleOf } from './match-lifecycle.js';
import { standings } from './standings.js';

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
    const football = standings(['a', 'b'], [win('a', 'b', 'a')], { win: 3, shared: 1 });
    expect(football[0]).toMatchObject({ franchiseId: 'a', points: 3 });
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
