import { randomBytes, randomUUID } from 'node:crypto';
import type { AuctionDetail, LiveSnapshot } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveStore } from '../src/live/live-store.js';
import { LiveService } from '../src/live/live.service.js';
import { PersistenceWorker } from '../src/live/persistence.worker.js';
import type { Browser } from './support/app.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;
let store: LiveStore;

beforeAll(async () => {
  t = await startTestApp({
    LIVE_OPEN_MS: '20000',
    LIVE_EXTEND_MS: '10000',
    LIVE_AUTO_NEXT: 'true',
    LIVE_NEXT_MS: '600',
    LIVE_SALE_MS: '1200',
  });
  live = t.app.get(LiveService);
  store = t.app.get(LiveStore);
});

afterAll(async () => {
  await t?.close();
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function room() {
  const host = await signUp(t);
  const org = await host.browser.post('/api/orgs', { name: 'Flow League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Flow ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  return { host, orgId, auction, base: `/api/orgs/${orgId}/auctions/${auction.id}` };
}

async function start(browser: Browser, base: string, version: number) {
  await browser.post(`${base}/status`, { status: 'ready', expectedVersion: version });
  const started = await browser.post(`${base}/live/start`);
  expect(started.statusCode, started.body).toBe(200);
  return started.json<{ snapshot: LiveSnapshot }>().snapshot;
}

const snapshotOf = async (browser: Browser, base: string) =>
  (await browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>().snapshot;

// Polls until the room reaches a state, for the parts the hammer loop drives on its own
async function until(
  browser: Browser,
  base: string,
  test: (s: LiveSnapshot) => boolean,
  tries = 40,
) {
  for (let i = 0; i < tries; i++) {
    const snapshot = await snapshotOf(browser, base);
    if (test(snapshot)) return snapshot;
    await sleep(100);
  }
  throw new Error('The room never got there');
}

describe('the flow of a live room', () => {
  it('runs only the teams that have owners once two or more are taken', async () => {
    const { host, auction, base } = await room();
    const [first, second, unowned] = auction.franchises;
    for (const [name, team] of [
      ['Riya', first!],
      ['Sam', second!],
    ] as const) {
      const player = await signUp(t);
      const joined = await player.browser.post(`/api/rooms/${auction.joinCode}/join`, {
        displayName: name,
        franchiseId: team.id,
      });
      expect(joined.statusCode, joined.body).toBe(200);
    }

    const started = await start(host.browser, base, auction.version);
    expect(Object.keys(started.teams).sort()).toEqual([first!.id, second!.id].sort());

    const { snapshot } = (await host.browser.post(`${base}/live/next`)).json<{
      snapshot: LiveSnapshot;
    }>();
    const lot = snapshot.lot!;
    // Not even the auctioneer can bid for a team that is sitting this one out
    expect(
      await live.bid(host.userId, {
        auctionId: auction.id,
        franchiseId: unowned!.id,
        amount: lot.price,
        requestId: randomBytes(9).toString('base64url'),
      }),
    ).toMatchObject({ ok: false, code: 'no_team' });
  });

  it('lets only the host bring the hammer down', async () => {
    const { host, auction, base } = await room();
    const owner = await signUp(t);
    await owner.browser.post(`/api/rooms/${auction.joinCode}/join`, {
      displayName: 'Riya',
      franchiseId: auction.franchises[0]!.id,
    });
    await start(host.browser, base, auction.version);
    await host.browser.post(`${base}/live/next`);
    for (const action of ['sold', 'unsold', 'pause', 'next']) {
      expect((await owner.browser.post(`${base}/live/${action}`)).statusCode).toBe(403);
    }
    expect((await snapshotOf(host.browser, base)).phase).toBe('bidding');
  });

  it('keeps every team in play when fewer than two have owners', async () => {
    const { host, auction, base } = await room();
    const started = await start(host.browser, base, auction.version);
    expect(Object.keys(started.teams)).toHaveLength(auction.franchises.length);
  });

  it('refuses a bid meant for a player who is no longer under the hammer', async () => {
    const { host, auction, base } = await room();
    await start(host.browser, base, auction.version);
    const { snapshot } = (await host.browser.post(`${base}/live/next`)).json<{
      snapshot: LiveSnapshot;
    }>();
    const bid = (playerId: string) =>
      live.bid(host.userId, {
        auctionId: auction.id,
        franchiseId: auction.franchises[0]!.id,
        amount: snapshot.lot!.price,
        requestId: randomBytes(9).toString('base64url'),
        playerId,
      });
    expect(await bid(randomUUID())).toMatchObject({ ok: false, code: 'moved_on' });
    expect(await bid(snapshot.lot!.playerId)).toMatchObject({ ok: true });
  });

  it('brings the next player up on its own, and holds the flow when paused between lots', async () => {
    const { host, auction, base } = await room();
    // The first player comes up without anyone pressing Next
    const started = await start(host.browser, base, auction.version);
    expect(started.nextLotAt).not.toBeNull();
    const first = await until(host.browser, base, (s) => s.phase === 'bidding');
    expect(first.lot?.lot).toBe(1);

    expect((await host.browser.post(`${base}/live/unsold`)).statusCode).toBe(200);
    const between = await snapshotOf(host.browser, base);
    expect(between.phase).toBe('idle');
    // The next player waits for the unsold moment to play out on every screen, then the break
    expect(between.nextLotAt! - between.now).toBeGreaterThan(1200 + 600 - 300);
    const second = await until(host.browser, base, (s) => s.phase === 'bidding');
    expect(second.lot?.lot).toBe(2);

    await host.browser.post(`${base}/live/unsold`);
    const held = (await host.browser.post(`${base}/live/pause`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(held).toMatchObject({ phase: 'idle', held: true, nextLotAt: null });
    await sleep(900);
    expect((await snapshotOf(host.browser, base)).phase).toBe('idle');

    expect((await host.browser.post(`${base}/live/resume`)).statusCode).toBe(200);
    const third = await until(host.browser, base, (s) => s.phase === 'bidding');
    expect(third.lot?.lot).toBe(3);
  });

  it('pauses bidding while the auctioneer is away and carries on when they are back', async () => {
    const { host, auction, base } = await room();
    await start(host.browser, base, auction.version);
    await host.browser.post(`${base}/live/next`);

    const now = await store.now();
    await store.markRunner(auction.id, host.userId, now - 10_000);
    await live.watchHost(auction.id, now);
    expect(await snapshotOf(host.browser, base)).toMatchObject({
      phase: 'paused',
      pausedBy: 'host-away',
    });

    await live.auctioneerHere(auction.id, host.userId);
    await live.watchHost(auction.id, await store.now());
    expect(await snapshotOf(host.browser, base)).toMatchObject({
      phase: 'bidding',
      pausedBy: null,
    });

    // Gone for longer than the room will wait: the auction goes on without them
    const later = await store.now();
    await store.markRunner(auction.id, host.userId, later - 200_000);
    await live.watchHost(auction.id, later);
    expect((await snapshotOf(host.browser, base)).phase).toBe('bidding');
  });

  it('waits for someone to come back once nobody has been in the room for ten minutes', async () => {
    const { host, auction, base } = await room();
    await start(host.browser, base, auction.version);
    await host.browser.post(`${base}/live/next`);

    const now = await store.now();
    await store.markRunner(auction.id, host.userId, now - 11 * 60_000);
    await live.watchHost(auction.id, now);
    expect(await snapshotOf(host.browser, base)).toMatchObject({
      phase: 'paused',
      pausedBy: 'host-away',
    });
    // Still nobody: it stays paused rather than running on with bots
    await live.watchHost(auction.id, now + 60_000);
    expect((await snapshotOf(host.browser, base)).phase).toBe('paused');

    await live.auctioneerHere(auction.id, host.userId);
    await live.watchHost(auction.id, await store.now());
    expect(await snapshotOf(host.browser, base)).toMatchObject({
      phase: 'bidding',
      pausedBy: null,
    });
  });

  it('pauses the lot while a team owner has lost connection and carries on when they return', async () => {
    const { host, auction, base } = await room();
    await start(host.browser, base, auction.version);
    await host.browser.post(`${base}/live/next`);
    const team = auction.franchises[0]!.id;

    const now = await store.now();
    await store.markOwner(auction.id, team, now - 10_000);
    await live.watchHost(auction.id, now);
    expect(await snapshotOf(host.browser, base)).toMatchObject({
      phase: 'paused',
      pausedBy: 'team-away',
    });

    await store.markOwner(auction.id, team, await store.now());
    await live.watchHost(auction.id, await store.now());
    expect(await snapshotOf(host.browser, base)).toMatchObject({
      phase: 'bidding',
      pausedBy: null,
    });

    // Gone for longer than the room will wait: they stop holding the lot up
    const later = await store.now();
    await store.markOwner(auction.id, team, later - 200_000);
    await live.watchHost(auction.id, later);
    expect((await snapshotOf(host.browser, base)).phase).toBe('bidding');
    expect(await store.ownersLastSeen(auction.id)).toEqual({});
  });

  it('lets bots take empty teams chosen at the start and bid for them on their own', async () => {
    const { host, auction, base } = await room();
    const [owned, ...rest] = auction.franchises;
    const owner = await signUp(t);
    await owner.browser.post(`/api/rooms/${auction.joinCode}/join`, {
      displayName: 'Riya',
      franchiseId: owned!.id,
    });
    const bots = rest.slice(0, 3).map((team) => team.id);
    await host.browser.post(`${base}/status`, {
      status: 'ready',
      expectedVersion: auction.version,
    });
    const started = await host.browser.post(`${base}/live/start`, { bots });
    expect(started.statusCode, started.body).toBe(200);
    const snapshot = started.json<{ snapshot: LiveSnapshot }>().snapshot;
    expect(Object.keys(snapshot.teams).sort()).toEqual([owned!.id, ...bots].sort());

    const detail = (await host.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(
      detail.franchises
        .filter((team) => team.bot)
        .map((team) => team.id)
        .sort(),
    ).toEqual([...bots].sort());

    // Nobody touches the paddle: the bots open the bidding between themselves
    const bidding = await until(
      host.browser,
      base,
      (s) => s.phase === 'bidding' && s.lot?.leaderId != null,
      80,
    );
    expect(bots).toContain(bidding.lot!.leaderId);

    // A bot's bid is kept like anyone's, stored without a person behind it
    await t.app.get(PersistenceWorker).drain(auction.id);
    expect(await store.deadLetterCount(auction.id)).toBe(0);
    const history = await host.browser.get(`${base}/live/events?after=0`);
    expect(history.json<{ events: { type: string }[] }>().events.map((e) => e.type)).toContain(
      'bid',
    );
  });

  it('never pauses for an auctioneer the room has not heard from since it was loaded', async () => {
    const { host, auction, base } = await room();
    await start(host.browser, base, auction.version);
    await host.browser.post(`${base}/live/next`);
    await live.watchHost(auction.id, (await store.now()) + 60_000);
    expect((await snapshotOf(host.browser, base)).phase).toBe('bidding');
  });
});
