import { describe, expect, it } from 'vitest';
import { bidBlocker, mostTeamCanBid } from './live.js';

const rules = { squadMin: 11, squadMax: 11, overseasMax: 4, managers: true, floor: 50 };
const team = (
  squad: number,
  purse: number,
  extra: { coaches?: number; overseas?: number } = {},
) => ({
  purse,
  squad,
  overseas: extra.overseas ?? 0,
  coaches: extra.coaches ?? 0,
});
const player = { role: 'midfielder', overseas: false };
const manager = { role: 'coach', overseas: false };

describe('bid rules', () => {
  it('keeps the cheapest price back for every other place in the minimum squad', () => {
    // Ten places still to fill after this one, at 50 each
    expect(mostTeamCanBid(team(0, 1000), false, rules)).toBe(500);
    expect(bidBlocker(team(0, 1000), player, 500, rules)).toBeNull();
    expect(bidBlocker(team(0, 1000), player, 510, rules)).toBe('purse_reserve');
  });

  it('lets the last place take the whole purse', () => {
    expect(mostTeamCanBid(team(10, 300), false, rules)).toBe(300);
  });

  it('keeps every remaining place paid for when the lot is a manager', () => {
    expect(mostTeamCanBid(team(9, 300), true, rules)).toBe(200);
    expect(bidBlocker(team(9, 300), manager, 250, rules)).toBe('purse_reserve');
  });

  it('keeps the last football place for the manager', () => {
    expect(bidBlocker(team(11, 900), player, 50, rules)).toBe('manager_only');
    expect(bidBlocker(team(11, 900, { coaches: 1 }), player, 50, rules)).toBe('squad_full');
    expect(bidBlocker(team(11, 900), manager, 50, rules)).toBeNull();
    expect(bidBlocker(team(11, 900, { coaches: 1 }), manager, 50, rules)).toBe('coach_full');
  });

  it('checks overseas places and the purse itself', () => {
    const abroad = { role: 'forward', overseas: true };
    expect(bidBlocker(team(3, 900, { overseas: 4 }), abroad, 50, rules)).toBe('overseas_full');
    expect(bidBlocker(team(10, 40), player, 50, rules)).toBe('insufficient_purse');
  });
});
