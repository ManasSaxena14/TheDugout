import { describe, expect, it } from 'vitest';
import {
  checkScoringEvent,
  cricketNext,
  type CricketState,
  guestRef,
  isDoOrDie,
  type KabaddiState,
  type FootballState,
  replayScore,
  type ScoringContext,
  type ScoringEvent,
  scoreSoFar,
} from './scoring.js';

const ctx: ScoringContext = {
  homeId: 'H',
  awayId: 'A',
  overs: 2,
  squads: {
    H: ['h1', 'h2', 'h3', 'h4', 'h5'],
    A: ['a1', 'a2', 'a3', 'a4', 'a5'],
  },
};

const ev = (type: string, payload: Record<string, unknown> = {}): ScoringEvent => ({
  type,
  payload,
});
const ball = (runs: number, more: Record<string, unknown> = {}) => ev('ball', { runs, ...more });
const start = (battingId = 'H') =>
  battingId === 'H'
    ? ev('innings_start', { battingId: 'H', strikerId: 'h1', nonStrikerId: 'h2', bowlerId: 'a1' })
    : ev('innings_start', { battingId: 'A', strikerId: 'a1', nonStrikerId: 'a2', bowlerId: 'h1' });

// Records events one by one through the same check the server runs, failing on any refusal
function play(sport: 'cricket' | 'kabaddi' | 'football', events: ScoringEvent[]) {
  const history: ScoringEvent[] = [];
  for (const event of events) {
    const problem = checkScoringEvent(sport, history, event, ctx);
    expect(problem, `${event.type} ${JSON.stringify(event.payload)}`).toBeNull();
    history.push(event);
  }
  return { history, board: replayScore(sport, history, ctx)! };
}
const cricket = (events: ScoringEvent[]) => play('cricket', events).board.state as CricketState;
const refused = (
  sport: 'cricket' | 'kabaddi' | 'football',
  history: ScoringEvent[],
  next: ScoringEvent,
) => checkScoringEvent(sport, history, next, ctx);

describe('cricket scoring', () => {
  it('adds runs, rotates the strike on odd runs and changes ends at the end of the over', () => {
    const state = cricket([start(), ball(1), ball(4), ball(0), ball(2), ball(6), ball(1)]);
    const [innings] = state.innings;
    expect(innings).toMatchObject({ runs: 14, balls: 6, wickets: 0, bowlerId: null });
    const h1 = innings!.batters.find((b) => b.id === 'h1')!;
    const h2 = innings!.batters.find((b) => b.id === 'h2')!;
    // h1 took a single, h2 faced the rest of the over until the last ball's single
    expect(h1).toMatchObject({ runs: 1, balls: 1 });
    expect(h2).toMatchObject({ runs: 13, balls: 5, fours: 1, sixes: 1 });
    // h2 ran a single off the last ball, then the ends changed: h2 faces the next over
    expect(innings!.strikerId).toBe('h2');
    expect(innings!.bowlers[0]).toMatchObject({ balls: 6, runs: 14, maidens: 0 });
    expect(cricketNext(state)).toBe('bowler');
  });

  it('counts extras the way the laws do', () => {
    const state = cricket([
      start(),
      ball(0, { extra: 'wide' }), // 1 wide
      ball(4, { extra: 'wide' }), // 5 wides, not a legal ball
      ball(2, { extra: 'no_ball' }), // 1 no-ball + 2 to the batter
      ball(1, { extra: 'leg_bye' }), // legal, not the bowler's
      ball(4, { extra: 'bye' }),
    ]);
    const [innings] = state.innings;
    expect(innings!.runs).toBe(1 + 5 + 3 + 1 + 4);
    expect(innings!.balls).toBe(2);
    expect(innings!.extras).toEqual({ wide: 6, noBall: 1, bye: 4, legBye: 1 });
    expect(innings!.bowlers[0]).toMatchObject({ runs: 9, balls: 2 });
    const h1 = innings!.batters.find((b) => b.id === 'h1')!;
    expect(h1).toMatchObject({ runs: 2, balls: 2 });
  });

  it('credits the bowler, records the fall of wicket and waits for the next batter', () => {
    const { history, board } = play('cricket', [
      start(),
      ball(1),
      ball(0, { wicket: { kind: 'bowled' } }),
    ]);
    const innings = (board.state as CricketState).innings[0]!;
    expect(innings.wickets).toBe(1);
    expect(innings.batters.find((b) => b.id === 'h2')!.out).toEqual({
      kind: 'bowled',
      bowlerId: 'a1',
    });
    expect(innings.fallOfWickets).toEqual([{ wicket: 1, runs: 1, balls: 2, playerId: 'h2' }]);
    expect(cricketNext(board.state as CricketState)).toBe('batter');
    expect(refused('cricket', history, ball(1))).toMatch(/next batter/);
    expect(refused('cricket', history, ev('new_batter', { playerId: 'h1' }))).toMatch(/has batted/);
    expect(refused('cricket', history, ev('new_batter', { playerId: 'a3' }))).toMatch(
      /next batter/,
    );
    const next = play('cricket', [
      ...history,
      ev('new_batter', { playerId: guestRef('Sub Fielder') }),
    ]);
    expect((next.board.state as CricketState).innings[0]!.strikerId).toBe('guest:Sub Fielder');
  });

  it('allows a run out of the non-striker and not a bowled one, and nothing silly off a wide', () => {
    const history = [start()];
    expect(
      refused('cricket', history, ball(0, { wicket: { kind: 'bowled', outId: 'h2' } })),
    ).toMatch(/non-striker/);
    expect(
      refused('cricket', history, ball(0, { extra: 'wide', wicket: { kind: 'caught' } })),
    ).toMatch(/wide/);
    expect(
      refused('cricket', history, ball(0, { extra: 'no_ball', wicket: { kind: 'bowled' } })),
    ).toMatch(/no-ball/);
    const state = cricket([...history, ball(1, { wicket: { kind: 'run_out', outId: 'h2' } })]);
    const innings = state.innings[0]!;
    // The single was run, so h1 and h2 crossed; h2 was run out at the striker's end
    expect(innings.runs).toBe(1);
    expect(innings.bowlers[0]!.wickets).toBe(0);
    expect(innings.strikerId).toBeNull();
    expect(innings.nonStrikerId).toBe('h1');
  });

  it('refuses the same bowler twice in a row and more than a fifth of the overs', () => {
    const over = [ball(0), ball(0), ball(0), ball(0), ball(0), ball(0)];
    const { history, board } = play('cricket', [start(), ...over]);
    // A maiden
    expect((board.state as CricketState).innings[0]!.bowlers[0]!.maidens).toBe(1);
    expect(refused('cricket', history, ev('new_bowler', { playerId: 'a1' }))).toMatch(/two overs/);
    expect(refused('cricket', history, ev('new_bowler', { playerId: 'h3' }))).toMatch(/bowler/);
    // Two overs a side: at most one over each
    const ten = { ...ctx, overs: 10 };
    const tenOvers: ScoringEvent[] = [start(), ...over];
    for (const bowler of ['a2', 'a1', 'a2', 'a1']) {
      tenOvers.push(ev('new_bowler', { playerId: bowler }), ...over);
    }
    // a1 has bowled 3 overs: the most in a 10-over innings is 2
    expect(checkScoringEvent('cricket', tenOvers.slice(0, -6), tenOvers.at(-7)!, ten)).toMatch(
      /at most 2 overs/,
    );
  });

  it('closes the innings at the end of the overs and sets the target', () => {
    const over = (bowler: string) => [
      ev('new_bowler', { playerId: bowler }),
      ...Array.from({ length: 6 }, () => ball(1)),
    ];
    const state = cricket([start(), ...Array.from({ length: 6 }, () => ball(1)), ...over('a2')]);
    expect(state.innings[0]!.closed).toBe('overs');
    expect(state.target).toBe(13);
    expect(cricketNext(state)).toBe('innings');
  });

  it('ends the chase the moment the target is passed, and the match with it', () => {
    const first = [start(), ball(6), ball(0, { wicket: { kind: 'caught' } }), ev('end_innings')];
    const { history, board } = play('cricket', [...first, start('A'), ball(4), ball(1), ball(2)]);
    const state = board.state as CricketState;
    expect(state.target).toBe(7);
    expect(state.innings[1]).toMatchObject({ runs: 7, closed: 'target' });
    expect(cricketNext(state)).toBe('over');
    expect(refused('cricket', history, ball(1))).toMatch(/innings/);
    expect(scoreSoFar(board, ctx)).toEqual({
      home: { total: 6, wickets: 1, balls: 2 },
      away: { total: 7, wickets: 0, balls: 3 },
      firstId: 'H',
    });
  });

  it('counts a chase won off the last ball as reaching the target, not running out of overs', () => {
    const over = Array.from({ length: 6 }, () => ball(1));
    const state = cricket([
      start(),
      ...over,
      ev('new_bowler', { playerId: 'a2' }),
      ...over,
      ev('innings_start', { battingId: 'A', strikerId: 'a1', nonStrikerId: 'a2', bowlerId: 'h1' }),
      ...over,
      ev('new_bowler', { playerId: 'h2' }),
      ball(1),
      ball(1),
      ball(1),
      ball(1),
      ball(1),
      ball(2),
    ]);
    expect(state.innings[1]).toMatchObject({ runs: 13, balls: 12, closed: 'target' });
  });

  it('closes an innings when the tenth wicket falls', () => {
    const big = { ...ctx, overs: 20, squads: { H: [], A: ['a1'] } };
    const events: ScoringEvent[] = [
      ev('innings_start', {
        battingId: 'H',
        strikerId: guestRef('B1'),
        nonStrikerId: guestRef('B2'),
        bowlerId: 'a1',
      }),
    ];
    for (let i = 3; i <= 12; i++) {
      events.push(ball(0, { wicket: { kind: 'bowled' } }));
      if (i <= 11) events.push(ev('new_batter', { playerId: guestRef(`B${i}`) }));
      // Six wickets end the first over: a new bowler takes the next
      if (i === 8) events.push(ev('new_bowler', { playerId: guestRef('Second Bowler') }));
    }
    for (const [index, event] of events.entries()) {
      expect(checkScoringEvent('cricket', events.slice(0, index), event, big)).toBeNull();
    }
    const board = replayScore('cricket', events, big)!;
    const innings = (board.state as CricketState).innings[0]!;
    expect(innings.wickets).toBe(10);
    expect(innings.closed).toBe('all_out');
  });

  it('refuses a second team batting twice and openers who are the same player', () => {
    expect(
      refused(
        'cricket',
        [],
        ev('innings_start', {
          battingId: 'H',
          strikerId: 'h1',
          nonStrikerId: 'h1',
          bowlerId: 'a1',
        }),
      ),
    ).toMatch(/different/);
    const first = [start(), ev('end_innings')];
    expect(refused('cricket', first, start('H'))).toMatch(/other team/);
  });
});

describe('kabaddi scoring', () => {
  const raid = (teamId: string, more: Record<string, unknown> = {}) =>
    ev('kabaddi_raid', { teamId, touch: 0, ...more });

  it('scores touch and bonus points, tackles, and alternates the raids', () => {
    const { history, board } = play('kabaddi', [
      raid('H', { touch: 2, bonus: true }),
      raid('A', { tackled: true }),
      raid('H', { tackled: true, superTackle: true }),
      ev('kabaddi_all_out', { teamId: 'H' }),
    ]);
    const state = board.state as KabaddiState;
    expect(state.score).toEqual({ H: 3 + 1 + 2, A: 2 });
    expect(state.breakdown.H).toEqual({ raid: 3, tackle: 1, allOut: 2, extra: 0 });
    expect(refused('kabaddi', history, raid('H'))).toMatch(/other team/);
    expect(refused('kabaddi', history, raid('A', { touch: 1, tackled: true }))).toMatch(
      /no touch points/,
    );
  });

  it('makes the third raid after two empty ones a do-or-die, and gives a point if it fails', () => {
    const { board } = play('kabaddi', [raid('H'), raid('A'), raid('H'), raid('A', { touch: 1 })]);
    const state = board.state as KabaddiState;
    expect(isDoOrDie(state, 'H')).toBe(true);
    expect(isDoOrDie(state, 'A')).toBe(false);
    const after = play('kabaddi', [
      raid('H'),
      raid('A'),
      raid('H'),
      raid('A', { touch: 1 }),
      raid('H'),
    ]).board.state as KabaddiState;
    // The do-or-die raider came back empty: out, and a point to the defence
    expect(after.score).toEqual({ H: 0, A: 2 });
    expect(after.raids.at(-1)!.doOrDie).toBe(true);
    expect(isDoOrDie(after, 'H')).toBe(false);
  });
});

describe('football scoring', () => {
  it('counts goals, own goals for the other side, and sends a player off on a second yellow', () => {
    const { history, board } = play('football', [
      ev('goal', { teamId: 'H', playerId: 'h1', minute: 12 }),
      ev('goal', { teamId: 'H', playerId: 'a2', minute: 30, ownGoal: true }),
      ev('card', { teamId: 'A', playerId: 'a3', color: 'yellow', minute: 40 }),
      ev('half_time'),
      ev('card', { teamId: 'A', playerId: 'a3', color: 'yellow', minute: 60 }),
      ev('goal', { teamId: 'A', playerId: 'a1', minute: 88, penalty: true }),
    ]);
    const state = board.state as FootballState;
    expect(state.score).toEqual({ H: 2, A: 1 });
    expect(state.half).toBe(2);
    expect(state.cards.at(-1)!.color).toBe('second_yellow');
    expect(refused('football', history, ev('goal', { teamId: 'A', playerId: 'a3' }))).toMatch(
      /sent off/,
    );
    expect(refused('football', history, ev('goal', { teamId: 'H', playerId: 'a1' }))).toMatch(
      /not in that team/,
    );
    expect(refused('football', history, ev('goal', { teamId: 'H', minute: 200 }))).toMatch(
      /Minutes/,
    );
    expect(refused('football', history, ev('half_time'))).toMatch(/second half/);
    expect(scoreSoFar(board, ctx)).toEqual({ home: { total: 2 }, away: { total: 1 } });
  });

  it('has no score before anything is recorded, and refuses events from other sports', () => {
    expect(scoreSoFar(replayScore('football', [], ctx), ctx)).toBeNull();
    expect(refused('football', [], ball(1))).toMatch(/not an event/);
  });
});
