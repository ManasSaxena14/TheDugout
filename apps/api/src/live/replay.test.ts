import { describe, expect, it } from 'vitest';
import { applyEvent, initialState, replay, type ReplayEvent } from './replay.js';

const teams = ['a', 'b'];
const open = (seq: number, player: string, base = 100): ReplayEvent => ({
  seq,
  type: 'open',
  payload: { player, lot: seq, base },
});
const bid = (seq: number, team: string, amount: number): ReplayEvent => ({
  seq,
  type: 'bid',
  payload: { team, amount },
});
const sold = (
  seq: number,
  player: string,
  team: string,
  amount: number,
  overseas = '0',
): ReplayEvent => ({
  seq,
  type: 'sold',
  payload: { player, team, amount, overseas },
});

describe('replay', () => {
  it("keeps each team's latest sealed bid for the open lot", () => {
    const seal = (seq: number, team: string, amount: number): ReplayEvent => ({
      seq,
      type: 'seal',
      payload: { team, amount },
    });
    const state = replay(initialState(teams, 1000), [
      open(1, 'p1'),
      seal(2, 'a', 300),
      seal(3, 'b', 250),
      seal(4, 'a', 200),
    ]);
    expect(state.lot?.sealed).toEqual({ a: { amount: 200, seq: 4 }, b: { amount: 250, seq: 3 } });
    expect(state.lot?.price).toBe(100);
  });

  it('follows a lot from opening to sale', () => {
    const state = replay(initialState(teams, 1000), [
      open(1, 'p1'),
      bid(2, 'a', 100),
      bid(3, 'b', 150),
      sold(4, 'p1', 'b', 150, '1'),
    ]);
    expect(state.seq).toBe(4);
    expect(state.phase).toBe('idle');
    expect(state.lot).toBeNull();
    expect(state.teams.b).toEqual({ purse: 850, squad: 1, overseas: 1, coaches: 0 });
    expect(state.teams.a).toEqual({ purse: 1000, squad: 0, overseas: 0, coaches: 0 });
    expect(state.lastResult).toMatchObject({ type: 'sold', franchiseId: 'b', price: 150, lot: 1 });
  });

  it('counts a manager outside the squad, and takes it back on undo', () => {
    const coached = replay(initialState(teams, 1000), [
      open(1, 'c1'),
      bid(2, 'a', 100),
      { seq: 3, type: 'sold', payload: { player: 'c1', team: 'a', amount: 100, coach: '1' } },
    ]);
    expect(coached.teams.a).toEqual({ purse: 900, squad: 0, overseas: 0, coaches: 1 });
    expect(coached.lastResult?.coach).toBe(true);
    const undone = applyEvent(coached, {
      seq: 4,
      type: 'undo',
      payload: { team: 'a', amount: 100, coach: '1' },
    });
    expect(undone.teams.a).toEqual({ purse: 1000, squad: 0, overseas: 0, coaches: 0 });
  });

  it('keeps an open lot open, with its price and leader, until it is closed', () => {
    const state = replay(initialState(teams, 1000), [open(1, 'p1'), bid(2, 'a', 100)]);
    expect(state.phase).toBe('bidding');
    expect(state.lot).toEqual({ playerId: 'p1', lot: 1, price: 100, leaderId: 'a', sealed: {} });
  });

  it('pauses, resumes and ends', () => {
    const base = replay(initialState(teams, 1000), [
      open(1, 'p1'),
      { seq: 2, type: 'pause', payload: {} },
    ]);
    expect(base.phase).toBe('paused');
    expect(applyEvent(base, { seq: 3, type: 'resume', payload: {} }).phase).toBe('bidding');
    const ended = replay(initialState(teams, 1000), [
      open(1, 'p1'),
      { seq: 2, type: 'unsold', payload: { player: 'p1' } },
      { seq: 3, type: 'end', payload: {} },
    ]);
    expect(ended.phase).toBe('ended');
    expect(ended.lastResult).toMatchObject({ type: 'unsold', franchiseId: null });
  });

  it('gives a sale back exactly when it is undone', () => {
    const start = initialState(teams, 1000);
    const after = replay(start, [
      open(1, 'p1'),
      bid(2, 'a', 100),
      sold(3, 'p1', 'a', 100, '1'),
      { seq: 4, type: 'undo', payload: { player: 'p1', team: 'a', amount: 100, overseas: '1' } },
    ]);
    expect(after.teams).toEqual(start.teams);
    expect(after.lastResult).toBeNull();
    expect(after.phase).toBe('idle');
    expect(after.seq).toBe(4);
  });

  it('does not change the state it was given', () => {
    const start = initialState(teams, 1000);
    const copy = structuredClone(start);
    replay(start, [open(1, 'p1'), bid(2, 'a', 100), sold(3, 'p1', 'a', 100)]);
    expect(start).toEqual(copy);
  });

  it('resumes from a saved state exactly as from the start', () => {
    const events = [
      open(1, 'p1'),
      bid(2, 'a', 100),
      sold(3, 'p1', 'a', 100),
      open(4, 'p2'),
      bid(5, 'b', 100),
    ];
    const whole = replay(initialState(teams, 1000), events);
    const half = replay(initialState(teams, 1000), events.slice(0, 3));
    expect(replay(JSON.parse(JSON.stringify(half)) as typeof half, events.slice(3))).toEqual(whole);
  });
});
