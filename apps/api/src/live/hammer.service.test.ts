import { describe, expect, it, vi } from 'vitest';
import type { BotService } from './bots.js';
import { HammerService } from './hammer.service.js';
import type { LiveStore } from './live-store.js';
import type { LiveService } from './live.service.js';

const NOW = 1_000_000;

function setup(state: {
  running?: boolean;
  rooms?: string[];
  runnerSeen?: number | null;
  ownersSeen?: Record<string, number>;
}) {
  const timers: { due: string[]; next: string[]; running: boolean } = {
    due: [],
    next: [],
    running: state.running ?? false,
  };
  const store = {
    timers: vi.fn(() => Promise.resolve(timers)),
    activeAuctions: vi.fn(() => Promise.resolve(state.rooms ?? [])),
    now: vi.fn(() => Promise.resolve(NOW)),
    runnerLastSeen: vi.fn(() => Promise.resolve(state.runnerSeen ?? null)),
    ownersLastSeen: vi.fn(() => Promise.resolve(state.ownersSeen ?? {})),
  };
  const live = { closeDue: vi.fn(), autoNext: vi.fn(), watchHost: vi.fn() };
  const bots = { tick: vi.fn() };
  const hammer = new HammerService(
    store as unknown as LiveStore,
    live as unknown as LiveService,
    bots as unknown as BotService,
  );
  return { hammer, store, live };
}

describe('hammer pace', () => {
  it('looks every 100 ms while a clock is running', async () => {
    const { hammer, store } = setup({ running: true, rooms: ['a'] });
    expect(await hammer.tick()).toBe(100);
    // Rooms are only listed on the ticks that need them
    expect(store.activeAuctions).not.toHaveBeenCalled();
  });

  it('rests for 15 seconds when no room is running', async () => {
    const { hammer, store } = setup({});
    expect(await hammer.tick()).toBe(15_000);
    expect(store.timers).toHaveBeenCalledTimes(1);
  });

  it('watches every second while someone is in a room with no clock running', async () => {
    const { hammer, live } = setup({ rooms: ['a'], runnerSeen: NOW - 5_000 });
    expect(await hammer.tick()).toBe(1000);
    expect(live.watchHost).toHaveBeenCalledWith('a', NOW);
    const owners = setup({ rooms: ['a'], ownersSeen: { team: NOW - 1_000 } });
    expect(await owners.hammer.tick()).toBe(1000);
  });

  it('rests on a room left open that nobody has visited for a while', async () => {
    const { hammer, live } = setup({ rooms: ['a'], runnerSeen: NOW - 10 * 60_000 });
    expect(await hammer.tick()).toBe(15_000);
    // The room is still checked, so it carries on or pauses as before
    expect(live.watchHost).toHaveBeenCalledTimes(1);
  });

  it('closes due lots and brings up due players', async () => {
    const { hammer, store, live } = setup({ running: true });
    store.timers.mockResolvedValueOnce({ due: ['a'], next: ['b'], running: true });
    await hammer.tick();
    expect(live.closeDue).toHaveBeenCalledWith('a');
    expect(live.autoNext).toHaveBeenCalledWith('b');
  });
});
