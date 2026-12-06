import { randomBytes } from 'node:crypto';
import type { AuctionDetail, LiveSnapshot, PlayerPage } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { PersistenceWorker } from '../src/live/persistence.worker.js';
import type { Browser } from './support/app.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;

beforeAll(async () => {
  // The event writer only runs when a test asks, so the order it catches up in is fixed
  t = await startTestApp({
    LIVE_OPEN_MS: '60000',
    LIVE_EXTEND_MS: '30000',
    LIVE_WORKER_INTERVAL_MS: '10000',
  });
  live = t.app.get(LiveService);
});

afterAll(async () => {
  await t?.close();
});

const requestId = () => randomBytes(9).toString('base64url');

async function newAuction(body: Record<string, unknown>) {
  const owner = await signUp(t);
  const org = await owner.browser.post('/api/orgs', { name: 'Order League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Order ${randomBytes(3).toString('hex')}`,
    ...body,
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  return { owner, auction, base: `/api/orgs/${orgId}/auctions/${auction.id}` };
}

async function begin(browser: Browser, base: string) {
  const fresh = (await browser.get(base)).json<{ auction: AuctionDetail }>().auction;
  expect(
    (await browser.post(`${base}/status`, { status: 'ready', expectedVersion: fresh.version }))
      .statusCode,
  ).toBe(200);
  const started = await browser.post(`${base}/live/start`);
  expect(started.statusCode, started.body).toBe(200);
  return fresh;
}

async function next(browser: Browser, base: string, note = '') {
  const response = await browser.post(`${base}/live/next`);
  expect(response.statusCode, `${note} ${response.body}`).toBe(200);
  return response.json<{ snapshot: LiveSnapshot }>().snapshot;
}

// A small pool of our own: two teams, one place each
async function smallRoom(players: string[]) {
  const room = await newAuction({});
  const { owner, base } = room;
  for (const code of ['AAA', 'BBB']) {
    await owner.browser.post(`${base}/franchises`, {
      name: `Team ${code}`,
      code,
      primaryColor: '#112233',
      secondaryColor: '#445566',
    });
  }
  await owner.browser.post(`${base}/players/import`, {
    csv: `Name,Role,Country,Capped,Base Price\n${players.map((name) => `${name},BAT,India,no,50 L`).join('\n')}`,
  });
  const fresh = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
  const patched = await owner.browser.patch(base, {
    expectedVersion: fresh.version,
    rules: { ...fresh.rules, squadMin: 1, squadMax: 1, overseasMax: 0 },
  });
  expect(patched.statusCode, patched.body).toBe(200);
  return room;
}

describe('running order', () => {
  it('lays a league out like a real auction: marquee first, then the kinds in turn', async () => {
    const { owner, base } = await newAuction({ presetId: 'ipl-all-time' });
    const players: PlayerPage['players'] = [];
    let cursor: string | null = null;
    do {
      const page: PlayerPage = (
        await owner.browser.get(`${base}/players?limit=100${cursor ? `&cursor=${cursor}` : ''}`)
      ).json<PlayerPage>();
      players.push(...page.players);
      cursor = page.nextCursor;
    } while (cursor);
    expect(players.map((p) => p.lot)).toEqual(players.map((_, i) => i + 1));
    expect(players[0]!.setName).toBe('Marquee 1');
    const kinds = [...new Set(players.map((p) => p.setName))]
      .filter((name) => !name!.startsWith('Marquee'))
      .map((name) => name!.replace(/ \d+$/, ''));
    expect(kinds.slice(0, 5)).toEqual([
      'Batters',
      'Fast bowlers',
      'Wicket-keepers',
      'Spinners',
      'All-rounders',
    ]);
  });

  it('lets the auctioneer end mid-lot, sending the player under the hammer back unsold', async () => {
    const { owner, base } = await newAuction({ presetId: 'sample-league' });
    await begin(owner.browser, base);
    const open = await next(owner.browser, base);
    expect(open.lot).not.toBeNull();
    const ended = await owner.browser.post(`${base}/live/end`);
    expect(ended.statusCode, ended.body).toBe(200);
    expect(ended.json<{ snapshot: LiveSnapshot }>().snapshot.phase).toBe('ended');
    const auction = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(auction.status).toBe('completed');
    const unsold = (await owner.browser.get(`${base}/players?status=unsold`)).json<PlayerPage>();
    expect(unsold.players.map((p) => p.id)).toContain(open.lot!.playerId);
  });

  it('closes itself once every squad is full', async () => {
    const { owner, auction, base } = await smallRoom(['One', 'Two', 'Three']);
    const ready = await begin(owner.browser, base);
    for (const team of ready.franchises) {
      const lot = (await next(owner.browser, base)).lot!;
      const ack = await live.bid(owner.userId, {
        auctionId: auction.id,
        franchiseId: team.id,
        amount: lot.basePrice,
        requestId: requestId(),
      });
      expect(ack.ok).toBe(true);
      expect((await owner.browser.post(`${base}/live/sold`)).statusCode).toBe(200);
    }
    const after = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(after.status).toBe('completed');
  });

  it('brings unsold players back once, then ends', async () => {
    const { owner, auction, base } = await smallRoom(['Lonely', 'Unloved']);
    await begin(owner.browser, base);
    const called: string[] = [];
    // Two in the first pass, the same two again in the unsold round
    for (let i = 0; i < 4; i++) {
      called.push((await next(owner.browser, base, `call ${i}`)).lot!.playerId);
      // The event writer catches up only now, after the unsold players have come back: their
      // first-round unsold calls must not mark them unsold again
      if (i === 2) await t.app.get(PersistenceWorker).drain(auction.id);
      expect((await owner.browser.post(`${base}/live/unsold`)).statusCode).toBe(200);
    }
    expect(new Set(called).size).toBe(2);
    expect(called.slice(2).sort()).toEqual(called.slice(0, 2).sort());
    const after = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(after.status).toBe('completed');
  });
});
