import { CRORE, LAKH } from '@leagueforge/shared';
import { describe, expect, it } from 'vitest';
import { estimateRatings, parseCsv, parsePlayers, parsePrice } from './player-csv.js';

describe('parseCsv', () => {
  it('handles quotes, commas, doubled quotes and both line endings', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\n\nlast,')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"'],
      ['last', ''],
    ]);
  });
});

describe('parsePrice', () => {
  it('reads rupees, lakhs and crores', () => {
    expect(parsePrice('20000000')).toBe(2 * CRORE);
    expect(parsePrice('2 Cr')).toBe(2 * CRORE);
    expect(parsePrice('1.5cr')).toBe(1.5 * CRORE);
    expect(parsePrice('75 L')).toBe(75 * LAKH);
    expect(parsePrice('₹30 lakh')).toBe(30 * LAKH);
    expect(parsePrice('1,00,000')).toBe(LAKH);
    expect(parsePrice('cheap')).toBeUndefined();
    expect(parsePrice('0')).toBeUndefined();
  });
});

describe('parsePlayers', () => {
  const header = 'Name,Role,Country,Capped,Base Price,Set\n';

  it('maps aliases and infers overseas from the home country', () => {
    const { rows, errors } = parsePlayers(
      `${header}Asha Rao,WK,India,yes,2 Cr,Marquee\nLiam Hart,AR,England,capped,75 L,`,
      'India',
    );
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.ref, r.input.role, r.input.overseas, r.input.basePrice])).toEqual([
      ['asha-rao-india', 'wicket_keeper', false, 2 * CRORE],
      ['liam-hart-england', 'all_rounder', true, 75 * LAKH],
    ]);
    expect(rows[1]?.input.setName).toBeNull();
  });

  it('reports bad rows by line number and keeps the good ones', () => {
    const { rows, errors } = parsePlayers(
      `${header}Asha Rao,WK,India,yes,2 Cr,\nNo Role,Keeper-ish,India,no,50 L,\nCheap,BAT,India,no,free,\nAsha Rao,BAT,India,no,50 L,`,
      'India',
    );
    expect(rows).toHaveLength(1);
    expect(errors).toEqual([
      { row: 3, message: 'Unknown role "Keeper-ish"' },
      { row: 4, message: 'Unreadable base price "free"' },
      { row: 5, message: 'Same player as row 2' },
    ]);
  });

  it('rejects a file without the required columns', () => {
    expect(parsePlayers('Name,Country\nA,India', 'India').errors[0]?.message).toBe(
      'Missing a "role" column',
    );
  });

  it('reads photos from https URLs and resolves bare file names against a base', () => {
    const csv =
      'Name,Role,Country,Base Price,Image\nAsha Rao,WK,India,2 Cr,https://img.example.test/a.png\nKiran Das,BOWL,India,30 L,kiran.jpg\nPlain,BAT,India,30 L,';
    const withBase = parsePlayers(csv, 'India', '/presets/demo/players/');
    expect(withBase.errors).toEqual([]);
    expect(withBase.rows.map((r) => r.input.imageUrl)).toEqual([
      'https://img.example.test/a.png',
      '/presets/demo/players/kiran.jpg',
      null,
    ]);

    // Without a base, a bare file name is refused rather than guessed
    const without = parsePlayers(csv, 'India');
    expect(without.errors).toEqual([
      { row: 3, message: 'Unusable image "kiran.jpg"; use an https URL' },
    ]);
    expect(without.rows).toHaveLength(2);
  });

  it('refuses script and plain-http image addresses', () => {
    const csv =
      'Name,Role,Country,Base Price,Image\nA One,BAT,India,30 L,javascript:alert(1)\nB Two,BAT,India,30 L,http://insecure.example.test/b.png';
    const { rows, errors } = parsePlayers(csv, 'India', '/presets/demo/players/');
    expect(rows).toHaveLength(0);
    expect(errors.map((e) => e.row)).toEqual([2, 3]);
  });

  it('does not count an unknown country as overseas', () => {
    const { rows } = parsePlayers(
      'Name,Role,Country,Base Price\nSome Player,BAT,Unknown,30 L\nOther One,BAT,England,30 L',
      'India',
    );
    expect(rows.map((r) => r.input.overseas)).toEqual([false, true]);
  });
});

describe('estimateRatings', () => {
  const row = (role: string, basePrice: number, rating?: number) =>
    ({ row: 1, ref: String(basePrice), input: { role, basePrice, rating } }) as never;

  it('rates unrated players by their base price within their role, and leaves given ratings', () => {
    const rows = [row('bowler', 20), row('bowler', 50), row('bowler', 100), row('batter', 30, 77)];
    estimateRatings(rows);
    const ratings = (rows as { input: { rating: number } }[]).map((r) => r.input.rating);
    expect(ratings).toEqual([40, 68, 95, 77]);
  });

  it('rates a lone player in the middle and ties alike', () => {
    const rows = [row('keeper', 10), row('bowler', 10), row('bowler', 10)];
    estimateRatings(rows);
    const ratings = (rows as { input: { rating: number } }[]).map((r) => r.input.rating);
    expect(ratings[0]).toBe(68);
    expect(ratings[1]).toBe(ratings[2]);
  });
});
