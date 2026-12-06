import { CRORE, LAKH, teamGrades } from '@thedugout/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Env } from '../config/env.js';
import { plainPlan } from './assist.service.js';
import { filledGaps } from './squad-gaps.js';
import { GroqClient } from './groq.client.js';
import { plainHint } from './hint.service.js';
import { bestSide, gradeFor, type ScoredPlayer, scoreTeams } from './team-grades.js';
import { applyTidy } from './tidy.service.js';

let n = 0;
const player = (role: ScoredPlayer['role'], rating: number, price: number): ScoredPlayer => ({
  id: `p${++n}`,
  name: `Player ${n}`,
  role,
  price,
  basePrice: 20 * LAKH,
  rating,
  imageUrl: null,
  style: role === 'bowler' ? (n % 2 ? 'pace' : 'spin') : null,
  stats: null,
  overseas: false,
});

const balanced = (quality: number, price: number) => [
  player('wicket_keeper', quality, price),
  ...Array.from({ length: 5 }, () => player('batter', quality, price)),
  ...Array.from({ length: 2 }, () => player('all_rounder', quality, price)),
  ...Array.from({ length: 5 }, () => player('bowler', quality, price)),
];

describe('scoreTeams', () => {
  it('ranks the stronger, better balanced squad first and grades it higher', () => {
    const [first, second] = scoreTeams('cricket', { squadMin: 11, squadMax: 15 }, [
      {
        id: 'weak',
        name: 'Weak',
        spent: 13 * CRORE,
        purseRemaining: 0,
        squad: balanced(55, CRORE),
      },
      {
        id: 'strong',
        name: 'Strong',
        spent: 13 * CRORE,
        purseRemaining: 0,
        squad: balanced(90, CRORE),
      },
    ]);
    expect(first!.id).toBe('strong');
    expect(first!.score).toBeGreaterThan(second!.score);
    expect(teamGrades.indexOf(first!.grade)).toBeLessThan(teamGrades.indexOf(second!.grade));
    expect(first!.side).toHaveLength(11);
  });

  it('marks down a squad with nobody to bowl and names the gap', () => {
    const batters = Array.from({ length: 11 }, () => player('batter', 85, CRORE));
    const [team] = scoreTeams('cricket', { squadMin: 11, squadMax: 15 }, [
      { id: 'bats', name: 'Bats', spent: 11 * CRORE, purseRemaining: 0, squad: batters },
    ]);
    expect(team!.parts.balance).toBeLessThan(50);
    expect(team!.advice.some((a) => a.tone === 'need' && /bowlers/.test(a.text))).toBe(true);
  });

  it('calls the cheapest good player the best buy and never the same player an overpay', () => {
    const steal = player('batter', 92, 30 * LAKH);
    const dear = player('batter', 60, 9 * CRORE);
    const [team] = scoreTeams('cricket', { squadMin: 3, squadMax: 15 }, [
      {
        id: 't',
        name: 'T',
        spent: 0,
        purseRemaining: 0,
        squad: [steal, dear, player('bowler', 75, 2 * CRORE)],
      },
    ]);
    expect(team!.bestBuy?.playerId).toBe(steal.id);
    expect(team!.overpay?.playerId).toBe(dear.id);
  });

  it('names the true leader of each list: best buy, biggest buy, best player, hardest fought', () => {
    const steal = { ...player('batter', 80, 20 * LAKH), bids: 1 };
    const marquee = { ...player('batter', 85, 12 * CRORE), bids: 6 };
    const star = { ...player('bowler', 97, 6 * CRORE), bids: 3 };
    const war = { ...player('bowler', 60, 2 * CRORE), bids: 14 };
    const other = { ...player('all_rounder', 70, 3 * CRORE), bids: 2 };
    const [team] = scoreTeams('cricket', { squadMin: 5, squadMax: 15 }, [
      {
        id: 't',
        name: 'T',
        spent: 0,
        purseRemaining: 0,
        squad: [other, war, star, marquee, steal],
      },
    ]);
    expect(team!.picks.map((p) => [p.kinds, p.playerId])).toEqual([
      [['value'], steal.id],
      [['marquee'], marquee.id],
      [['star'], star.id],
      [['contested'], war.id],
    ]);
    expect(team!.picks[3]!.bids).toBe(14);
  });

  it('gives a player who leads two lists both labels and fills the card with the best of the rest', () => {
    // The dearest player is also the best rated, so the card names them once with both labels
    const both = { ...player('batter', 95, 10 * CRORE), bids: 1 };
    const steal = { ...player('bowler', 88, 20 * LAKH), bids: 1 };
    const next = { ...player('bowler', 82, 2 * CRORE), bids: 1 };
    const last = { ...player('batter', 65, 2 * CRORE), bids: 1 };
    const [team] = scoreTeams('cricket', { squadMin: 4, squadMax: 15 }, [
      { id: 't', name: 'T', spent: 0, purseRemaining: 0, squad: [last, next, steal, both] },
    ]);
    expect(team!.picks.map((p) => [p.kinds, p.playerId])).toEqual([
      [['value'], steal.id],
      [['marquee', 'star'], both.id],
      [['signing'], next.id],
      [['signing'], last.id],
    ]);
  });

  it('names one pick, with every label it earns, for a squad of one', () => {
    const only = player('batter', 90, CRORE);
    const [team] = scoreTeams('cricket', { squadMin: 1, squadMax: 15 }, [
      { id: 't', name: 'T', spent: CRORE, purseRemaining: 0, squad: [only] },
    ]);
    expect(team!.picks).toEqual([
      expect.objectContaining({ kinds: ['value', 'marquee', 'star'], playerId: only.id }),
    ]);
  });

  it('picks a keeper and five bowling options for a cricket side', () => {
    const squad = [
      player('wicket_keeper', 50, CRORE),
      ...Array.from({ length: 10 }, () => player('batter', 95, CRORE)),
      ...Array.from({ length: 5 }, () => player('bowler', 60, CRORE)),
    ];
    const side = bestSide('cricket', squad);
    expect(side).toHaveLength(11);
    expect(side.filter((p) => p.role === 'wicket_keeper')).toHaveLength(1);
    expect(side.filter((p) => p.role === 'bowler')).toHaveLength(5);
  });

  it('turns scores into grades', () => {
    expect(gradeFor(90)).toBe('A+');
    expect(gradeFor(71)).toBe('B+');
    expect(gradeFor(10)).toBe('D');
  });
});

describe('plainPlan', () => {
  it('reads the usual way of describing a room', () => {
    expect(plainPlan('8 teams, ₹100 Cr purse, 18 players each, 15 second clock')).toEqual({
      currency: 'INR',
      teamCount: 8,
      purse: 100 * CRORE,
      squadMin: 18,
      squadMax: 18,
      bidSeconds: 15,
    });
  });

  it('understands sports, other currencies and room switches', () => {
    expect(
      plainPlan('A football auction, 6 clubs, $50 million purse, sealed bids, 3 overseas'),
    ).toMatchObject({
      sport: 'football',
      teamCount: 6,
      currency: 'USD',
      purse: 50e6,
      format: 'sealed',
      overseasMax: 3,
    });
  });
});

describe('applyTidy', () => {
  const rows = [
    ['Player Name', 'Type', 'Nation', 'Reserve'],
    ['Ana Lee', 'WK-Bat', 'India', 'Rs 1.5 crore'],
    ['Ben Roy', 'Batsman', 'India', '50 L'],
    ['Cal Fox', 'Mystery', 'India', 'cheap'],
  ];

  it('renames columns, fixes roles and prices, and leaves what it cannot match', () => {
    const result = applyTidy(rows, 'cricket', {
      columns: [
        { header: 'Player Name', field: 'name' },
        { header: 'Type', field: 'role' },
        { header: 'Nation', field: 'country' },
        { header: 'Reserve', field: 'basePrice' },
      ],
      roles: [
        { value: 'WK-Bat', role: 'wicket_keeper' },
        // Not a cricket role, so it is refused
        { value: 'Mystery', role: 'goalkeeper' },
      ],
      prices: [{ value: 'Rs 1.5 crore', amount: 1.5 * CRORE }],
    });
    const [header, first] = result.csv.split('\n');
    expect(header).toBe('Name,Role,Country,Base Price');
    expect(first).toBe(`Ana Lee,wicket_keeper,India,${1.5 * CRORE}`);
    expect(result.changes.map((c) => c.kind)).toEqual([
      'column',
      'column',
      'column',
      'column',
      'role',
      'price',
    ]);
    expect(result.unmatched).toEqual(['Role "Mystery"', 'Price "cheap"']);
  });

  it('never maps two columns onto the same field', () => {
    const result = applyTidy(
      [
        ['Name', 'Full name', 'Role', 'Country', 'Base Price'],
        ['A', 'A B', 'Batter', 'India', '20 L'],
      ],
      'cricket',
      { columns: [{ header: 'Full name', field: 'name' }], roles: [], prices: [] },
    );
    expect(result.csv.split('\n')[0]).toBe('Name,Full name,Role,Country,Base Price');
    expect(result.changes).toEqual([]);
  });
});

describe('plainHint', () => {
  it('says whether the player fills a gap and what the purse allows', () => {
    expect(
      plainHint({
        name: 'Ana Lee',
        fills: ['No wicket-keepers yet: someone has to keep'],
        overseasFull: false,
        purse: '₹12 Cr',
        spotsLeft: 6,
        perSpot: '₹2 Cr',
      }),
    ).toBe(
      'Ana Lee would help with a gap (no wicket-keepers yet: someone has to keep). You have ₹12 Cr for 6 places, about ₹2 Cr each.',
    );
  });
});

describe('GroqClient', () => {
  const env = (key?: string) =>
    ({ GROQ_API_KEY: key, GROQ_MODEL: 'big', GROQ_FAST_MODEL: 'small' }) as unknown as Env;
  const request = { task: 't', facts: {}, timeoutMs: 1000, maxTokens: 10 };
  const reply = (content: string, status = 200) =>
    new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
  afterEach(() => vi.unstubAllGlobals());

  it('does nothing without a key', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await new GroqClient(env()).json(z.object({}), request)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('returns the answer when it has the shape asked for, and null when it does not', async () => {
    const schema = z.object({ line: z.string() });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply('{"line":"Sold!"}')));
    expect(await new GroqClient(env('k')).json(schema, request)).toEqual({ line: 'Sold!' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply('{"words":1}')));
    expect(await new GroqClient(env('k')).json(schema, request)).toBeNull();
  });

  it('backs off after a rate limit instead of calling again', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response('', { status: 429, headers: { 'retry-after': '60' } }));
    vi.stubGlobal('fetch', fetch);
    const client = new GroqClient(env('k'));
    expect(await client.json(z.object({}), request)).toBeNull();
    expect(await client.json(z.object({}), request)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('filledGaps', () => {
  it('counts a gap as filled only when its topic is no longer missing', () => {
    const before = [
      { tone: 'need' as const, text: '5 more players to reach the minimum of 5' },
      { tone: 'need' as const, text: 'Only 1 proper bowlers: a side needs four' },
      { tone: 'need' as const, text: 'No wicket-keepers yet: someone has to keep' },
    ];
    const after = [
      { tone: 'need' as const, text: '4 more players to reach the minimum of 5' },
      { tone: 'need' as const, text: 'Only 2 proper bowlers: a side needs four' },
      { tone: 'good' as const, text: '1 wicket-keepers' },
    ];
    expect(filledGaps(before, after).map((gap) => gap.text)).toEqual([
      'No wicket-keepers yet: someone has to keep',
    ]);
  });
});
