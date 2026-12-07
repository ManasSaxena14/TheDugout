import { describe, expect, it } from 'vitest';
import { botCeiling, taste } from './bots.js';

const CRORE = 10_000_000;
const limits = { teams: [], squadMin: 5, squadMax: 5, overseasMax: 2, floor: 50 * 100_000 };
const fresh = { purse: 60 * CRORE, squad: 0, overseas: 0, coaches: 0 };
const star = {
  playerId: 'star',
  rating: 99,
  basePrice: 2 * CRORE,
  overseas: false,
  role: 'forward' as const,
};

// A team id whose taste for the player is at least the given value
const keenTeam = (playerId: string, atLeast: number) => {
  for (let i = 0; ; i++) if (taste(playerId, `team-${i}`) >= atLeast) return `team-${i}`;
};

describe('bot valuations', () => {
  it('gives the same taste for the same player and team, and different ones across teams', () => {
    expect(taste('p1', 't1')).toBe(taste('p1', 't1'));
    const tastes = new Set(Array.from({ length: 20 }, (_, i) => taste('p1', `t${i}`)));
    expect(tastes.size).toBe(20);
  });

  it('pays well above the base price for a star, within its purse', () => {
    const ceiling = botCeiling(star, keenTeam('star', 0.5), fresh, limits);
    expect(ceiling).toBeGreaterThan(star.basePrice * 2);
    expect(ceiling).toBeLessThanOrEqual(fresh.purse);
  });

  it('keeps back enough to finish its squad', () => {
    const team = { purse: 6 * CRORE, squad: 1, overseas: 0, coaches: 0 };
    // Three more players must still be bought at the cheapest price left after this one
    const ceiling = botCeiling(star, keenTeam('star', 0.9), team, limits);
    expect(ceiling).toBeLessThanOrEqual(6 * CRORE - 3 * limits.floor);
  });

  it('stops buying once its squad is full or its overseas places are used', () => {
    expect(botCeiling(star, 'team-a', { ...fresh, squad: 5 }, limits)).toBe(0);
    expect(
      botCeiling({ ...star, overseas: true }, 'team-a', { ...fresh, overseas: 2 }, limits),
    ).toBe(0);
  });

  it('buys one manager outside the squad, and no second', () => {
    const coach = { ...star, playerId: 'coach', role: 'coach' as const };
    const full = { ...fresh, squad: 5 };
    expect(botCeiling(coach, 'team-a', full, limits)).toBeGreaterThanOrEqual(coach.basePrice);
    expect(botCeiling(coach, 'team-a', { ...full, coaches: 1 }, limits)).toBe(0);
  });

  it('passes on a lesser player it has no taste for, unless it is short of players', () => {
    const squadPlayer = {
      playerId: 'squad',
      rating: 70,
      basePrice: 50 * 100_000,
      overseas: false,
      role: 'forward' as const,
    };
    let cold = 'team-0';
    for (let i = 0; taste('squad', cold) >= 0.3; i++) cold = `team-${i}`;
    expect(botCeiling(squadPlayer, cold, { ...fresh, squad: 1 }, { ...limits, squadMin: 3 })).toBe(
      0,
    );
    // Every remaining slot must be filled: it bids whatever its taste
    expect(botCeiling(squadPlayer, cold, { ...fresh, squad: 1 }, limits)).toBeGreaterThanOrEqual(
      squadPlayer.basePrice,
    );
  });
});

// A whole auction between bots alone, run lot by lot with the bidding rules of the room: every
// bot must finish with a full squad and never overspend
describe('an auction run by bots alone', () => {
  const lakh = 100_000;
  const steps = [
    { upTo: 2 * CRORE, step: 10 * lakh },
    { upTo: 5 * CRORE, step: 25 * lakh },
    { upTo: 10 * CRORE, step: 50 * lakh },
    { upTo: null, step: CRORE },
  ];
  const next = (price: number) =>
    price + steps.find((band) => band.upTo === null || price < band.upTo)!.step;

  it('fills every squad within every purse, bringing unsold players back', () => {
    interface SimTeam {
      id: string;
      state: { purse: number; squad: number; overseas: number; coaches: number };
    }
    const teams: SimTeam[] = Array.from({ length: 8 }, (_, i) => ({
      id: `bot-${i}`,
      state: { purse: 60 * CRORE, squad: 0, overseas: 0, coaches: 0 },
    }));
    const pool = Array.from({ length: 50 }, (_, i) => {
      const rating = 99 - Math.floor(i / 2.6);
      const basePrice =
        rating >= 95 ? 2 * CRORE : rating >= 90 ? 1.5 * CRORE : rating >= 86 ? CRORE : 50 * lakh;
      return {
        playerId: `player-${i}`,
        rating,
        basePrice,
        overseas: i % 7 === 0,
        role: 'batter' as const,
      };
    });
    const room = { teams: teams.map((t) => t.id), squadMin: 5, squadMax: 5, overseasMax: 5 };

    for (let round = 0; round < 3; round++) {
      const unsold: typeof pool = [];
      for (const lot of pool) {
        const floor = Math.min(...pool.map((p) => p.basePrice));
        let price = lot.basePrice;
        let leader: SimTeam | null = null;
        for (;;) {
          const amount: number = leader ? next(price) : price;
          const keen: SimTeam[] = teams.filter(
            (team) =>
              team !== leader &&
              team.state.purse >= amount &&
              botCeiling(lot, team.id, team.state, { ...room, floor }) >= amount,
          );
          if (keen.length === 0) break;
          leader = keen[Math.floor(taste(lot.playerId, String(amount)) * keen.length)]!;
          price = amount;
        }
        if (leader) {
          leader.state.purse -= price;
          leader.state.squad += 1;
          if (lot.overseas) leader.state.overseas += 1;
        } else unsold.push(lot);
      }
      pool.splice(0, pool.length, ...unsold);
      if (teams.every((team) => team.state.squad === 5)) break;
    }

    for (const team of teams) {
      expect(team.state.squad).toBe(5);
      expect(team.state.purse).toBeGreaterThanOrEqual(0);
    }
  });
});
