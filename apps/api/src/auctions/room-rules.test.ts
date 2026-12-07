import { defaultAuctionRules } from '@thedugout/shared';
import { describe, expect, it } from 'vitest';
import { drawPool, roomRules, samplePool } from './auctions.service.js';
import { modesFor } from './presets.service.js';

const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};

const list = (counts: Record<string, number>) =>
  Object.entries(counts).flatMap(([role, total]) =>
    Array.from({ length: total }, (_, index) => ({ input: { role }, id: `${role}-${index}` })),
  );

describe('samplePool', () => {
  it('keeps the whole list when no size is asked for or the list is smaller', () => {
    const rows = list({ batter: 3, bowler: 2 });
    expect(samplePool(rows, null)).toHaveLength(5);
    expect(samplePool(rows, 10)).toHaveLength(5);
  });

  it('takes exactly the size asked, in each role’s share, without repeats', () => {
    const rows = list({ batter: 150, bowler: 130, all_rounder: 70, wicket_keeper: 20 });
    const pool = samplePool(rows, 60, seeded(7));
    expect(pool).toHaveLength(60);
    expect(new Set(pool.map((row) => row.id)).size).toBe(60);
    const count = (role: string) => pool.filter((row) => row.input.role === role).length;
    expect(count('batter')).toBeGreaterThanOrEqual(24);
    expect(count('bowler')).toBeGreaterThanOrEqual(21);
    expect(count('all_rounder')).toBeGreaterThanOrEqual(11);
    expect(count('wicket_keeper')).toBeGreaterThanOrEqual(3);
  });

  it('draws about two fifths of the pool from the best in each role', () => {
    // Ratings fall with the index, so the top tier of each role is its first indices
    const rows = Object.entries({
      batter: 130,
      bowler: 120,
      all_rounder: 80,
      wicket_keeper: 40,
    }).flatMap(([role, total]) =>
      Array.from({ length: total }, (_, index) => ({
        input: { role, rating: 100 - Math.floor((index / total) * 60) },
        id: `${role}-${index}`,
      })),
    );
    for (const seed of [1, 2, 3]) {
      const pool = samplePool(rows, 135, seeded(seed));
      expect(pool).toHaveLength(135);
      const stars = pool.filter((row) => row.input.rating >= 85).length;
      expect(stars).toBeGreaterThanOrEqual(50);
      expect(stars).toBeLessThanOrEqual(75);
    }
  });

  it('always includes the players a league insists on', () => {
    const rows = list({ batter: 40, bowler: 40 }).map((row, index) => ({
      ...row,
      input: { ...row.input, name: `Player ${index}`, rating: 50 },
    }));
    for (const seed of [1, 2, 3, 4]) {
      const pool = samplePool(rows, 10, seeded(seed), ['player 70', 'Player 3']);
      expect(pool).toHaveLength(10);
      expect(pool.map((row) => row.input.name)).toEqual(
        expect.arrayContaining(['Player 70', 'Player 3']),
      );
    }
  });

  it('keeps the chosen players in list order', () => {
    const rows = list({ batter: 40, bowler: 40 });
    const pool = samplePool(rows, 20, seeded(3));
    const positions = pool.map((row) => rows.indexOf(row));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
});

describe('drawPool', () => {
  const football = list({
    goalkeeper: 40,
    defender: 150,
    midfielder: 130,
    forward: 130,
    coach: 15,
  });

  it('puts exactly a manager per team and two more into every size of football pool', () => {
    for (const size of [null, 135, 60]) {
      const pool = drawPool('football', football, size, 9, [], seeded(3));
      const coaches = pool.filter((row) => row.input.role === 'coach');
      expect(coaches).toHaveLength(11);
      expect(pool).toHaveLength(size ?? 450 + 11);
    }
  });

  it('leaves other sports to the plain draw', () => {
    const rows = list({ batter: 150, bowler: 130 });
    expect(drawPool('cricket', rows, 60, 8, [], seeded(3))).toHaveLength(60);
  });
});

describe('modesFor', () => {
  it('works out three modes when a league spells none out', () => {
    const modes = modesFor('cricket', defaultAuctionRules, [], 400);
    expect(modes.map((mode) => mode.mode)).toEqual(['mega', 'mini', 'small']);
    expect(modes[0]).toMatchObject({ purse: defaultAuctionRules.purse, poolSize: null });
    expect(modes[1]).toMatchObject({ squadMin: 11, squadMax: 11, poolSize: 135 });
    expect(modes[2]).toMatchObject({ squadMin: 5, squadMax: 5, poolSize: 60 });
  });

  it('gives a cricket or football mega squad a minimum of 20 and a maximum of 25', () => {
    for (const sport of ['cricket', 'football'] as const) {
      const mega = modesFor(sport, defaultAuctionRules, [], 400, 10)[0];
      expect(mega).toMatchObject({ squadMin: 20, squadMax: 25 });
    }
  });

  it('puts a manager for every football team and two more in every size, outside the squad', () => {
    const modes = modesFor('football', defaultAuctionRules, [], 465, 9, 15);
    for (const mode of modes) expect(mode.coaches).toBe(11);
    expect(modes[0]).toMatchObject({ poolSize: null, players: 450 });
    expect(modes[1]).toMatchObject({ squadMin: 11, squadMax: 11, poolSize: 135, players: 124 });
    expect(modes[2]).toMatchObject({ squadMin: 5, squadMax: 5, poolSize: 60, players: 49 });
  });

  it('never asks for a pool larger than the list', () => {
    const modes = modesFor('kabaddi', defaultAuctionRules, [], 120);
    expect(modes[1]?.poolSize).toBeNull();
    expect(modes[1]?.squadMax).toBe(7);
  });
});

describe('roomRules', () => {
  const mini = {
    mode: 'mini' as const,
    label: 'Mini',
    purse: 1_200_000_000,
    squadMin: 11,
    squadMax: 11,
    overseasMax: 4,
    poolSize: 200,
    players: 200,
    coaches: 0,
  };

  it('applies the mode, then the control room choices', () => {
    const rules = roomRules(defaultAuctionRules, mini, {
      bidSeconds: 10,
      unsoldReturn: true,
      overseasMax: 6,
    });
    expect(rules).toMatchObject({
      purse: 1_200_000_000,
      squadMax: 11,
      overseasMax: 6,
      bidSeconds: 10,
      unsoldReturn: true,
      hideUpcoming: false,
    });
  });

  it('lifts the overseas limit to the squad size for no limit', () => {
    expect(roomRules(defaultAuctionRules, mini, { overseasMax: null }).overseasMax).toBe(11);
  });
});
