import { describe, expect, it } from 'vitest';
import { type ResultInput, readResult, tieBreak } from './match-result';

const home = { franchiseId: 'h', name: 'Harbour' };
const away = { franchiseId: 'a', name: 'Anchors' };
const entry = (total: string, wickets = '', overs = '') => ({ total, wickets, overs });

const cricket = (over: Partial<ResultInput>): ResultInput => ({
  sport: 'cricket',
  overs: 20,
  knockout: false,
  home,
  away,
  entries: { home: entry('180', '5', '20'), away: entry('170', '8', '20') },
  firstId: 'h',
  decidedBy: null,
  shootout: { home: '', away: '' },
  ...over,
});

describe('reading a cricket result', () => {
  it('names a win by runs when the side batting first won', () => {
    expect(readResult(cricket({}))).toMatchObject({
      result: {
        outcome: 'win',
        winnerId: 'h',
        summary: 'Harbour won by 10 runs',
        score: {
          home: { total: 180, wickets: 5, balls: 120 },
          away: { total: 170, wickets: 8, balls: 120 },
          firstId: 'h',
        },
      },
    });
  });

  it('names a win by wickets, with the balls to spare, when the chase came off', () => {
    const result = readResult(
      cricket({
        entries: { home: entry('150', '10', '18.3'), away: entry('151', '3', '17.2') },
      }),
    );
    expect(result).toMatchObject({
      result: { winnerId: 'a', summary: 'Anchors won by 7 wickets with 16 balls left' },
    });
  });

  it('ties a league match on level scores, and asks a knockout who won the super over', () => {
    const level = { home: entry('150', '8', '20'), away: entry('150', '6', '20') };
    expect(readResult(cricket({ entries: level }))).toMatchObject({
      result: { outcome: 'tie', winnerId: null, summary: 'Match tied' },
    });
    expect(readResult(cricket({ entries: level, knockout: true }))).toEqual({
      problem: 'Scores are level. Say who won the super over.',
    });
    expect(readResult(cricket({ entries: level, knockout: true, decidedBy: 'a' }))).toMatchObject({
      result: { outcome: 'win', winnerId: 'a', summary: 'Anchors won the super over' },
    });
  });

  it.each([
    [{ home: entry(''), away: entry('1', '1', '1') }, "Enter Harbour's score"],
    [{ home: entry('100', '11', '20'), away: entry('1', '1', '1') }, 'Wickets go from 0 to 10'],
    [{ home: entry('100', '2', '19.7'), away: entry('1', '1', '1') }, "Enter Harbour's overs"],
    [{ home: entry('100', '2', '21'), away: entry('1', '1', '1') }, 'Overs go up to 20'],
    [{ home: entry('100', '2', '0'), away: entry('1', '1', '1') }, 'overs'],
  ])('says what is missing or wrong (%#)', (entries, problem) => {
    const read = readResult(cricket({ entries }));
    expect('problem' in read && read.problem).toContain(problem);
  });

  it('refuses a chase won by a side that was bowled out', () => {
    const read = readResult(
      cricket({ entries: { home: entry('120', '9', '20'), away: entry('121', '10', '19') } }),
    );
    expect('problem' in read && read.problem).toContain('bowled out');
  });
});

describe('reading other results', () => {
  const read = (
    sport: 'football' | 'kabaddi' | 'basketball',
    h: string,
    a: string,
    knockout = false,
    shootout = { home: '', away: '' },
  ) =>
    readResult({
      sport,
      overs: null,
      knockout,
      home,
      away,
      entries: { home: entry(h), away: entry(a) },
      firstId: 'h',
      decidedBy: null,
      shootout,
    });

  it('writes the football score into the summary, draws in the league', () => {
    expect(read('football', '1', '3')).toMatchObject({
      result: { winnerId: 'a', summary: 'Anchors won 3–1', score: { home: { total: 1 } } },
    });
    expect(read('football', '2', '2')).toMatchObject({
      result: { outcome: 'draw', summary: 'Match drawn 2–2' },
    });
  });

  it('settles a level football knockout with a penalty shootout', () => {
    expect(read('football', '2', '2', true)).toEqual({
      problem: 'Level at full time. Enter the penalty shootout score.',
    });
    expect(read('football', '2', '2', true, { home: '4', away: '4' })).toEqual({
      problem: 'The penalty shootout needs a winner',
    });
    expect(read('football', '2', '2', true, { home: '4', away: '3' })).toMatchObject({
      result: {
        winnerId: 'h',
        summary: 'Harbour won 4–3 on penalties after 2–2',
        score: { shootout: { home: 4, away: 3 } },
      },
    });
  });

  it('ties kabaddi in the league and settles a knockout with the tie-breaker', () => {
    expect(read('kabaddi', '32', '32')).toMatchObject({
      result: { outcome: 'tie', summary: 'Match tied 32–32' },
    });
    expect(read('kabaddi', '32', '32', true, { home: '5', away: '6' })).toMatchObject({
      result: { winnerId: 'a', summary: 'Anchors won the tie-breaker 6–5 after 32–32' },
    });
  });

  it('never leaves basketball level', () => {
    const level = read('basketball', '98', '98');
    expect('problem' in level && level.problem).toContain('overtime');
    expect(read('basketball', '102', '98')).toMatchObject({
      result: { winnerId: 'h', summary: 'Harbour won 102–98' },
    });
  });
});

describe('the tie-break column', () => {
  const row = {
    franchiseId: 'x',
    played: 1,
    won: 1,
    lost: 0,
    shared: 0,
    points: 2,
    noResult: 0,
    bonus: 0,
    form: [],
  };
  it('shows net run rate to three places in cricket and the difference elsewhere', () => {
    expect(tieBreak('cricket', { ...row, scored: 0, conceded: 0, netRunRate: 1.6714 })).toBe(
      '+1.671',
    );
    expect(tieBreak('cricket', { ...row, scored: 0, conceded: 0, netRunRate: -0.5 })).toBe(
      '−0.500',
    );
    expect(tieBreak('cricket', { ...row, scored: 0, conceded: 0, netRunRate: null })).toBe('–');
    expect(tieBreak('football', { ...row, scored: 2, conceded: 5, netRunRate: null })).toBe('−3');
  });
});
