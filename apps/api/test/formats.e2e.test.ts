import { randomBytes } from 'node:crypto';
import {
  type AuctionDetail,
  type AuctionReport,
  type IncrementBand,
  type LiveSnapshot,
  nextBid,
} from '@leagueforge/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { RedisService } from '../src/redis/redis.service.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;

beforeAll(async () => {
  t = await startTestApp({ LIVE_OPEN_MS: '60000', LIVE_EXTEND_MS: '30000' });
  live = t.app.get(LiveService);
});

afterAll(async () => {
  await t?.close();
});

const requestId = () => randomBytes(9).toString('base64url');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// A started auction from the sample preset, optionally switched to sealed bids first
async function started(format: 'open' | 'sealed' = 'open') {
  const owner = await signUp(t);
  const org = await owner.browser.post('/api/orgs', { name: 'Format League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Formats ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
  });
  let auction = created.json<{ auction: AuctionDetail }>().auction;
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
  if (format === 'sealed') {
    const patched = await owner.browser.patch(base, {
      expectedVersion: auction.version,
      rules: { ...auction.rules, format: 'sealed' },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    auction = patched.json<{ auction: AuctionDetail }>().auction;
    expect(auction.rules.format).toBe('sealed');
  }
  await owner.browser.post(`${base}/status`, { status: 'ready', expectedVersion: auction.version });
  expect((await owner.browser.post(`${base}/live/start`)).statusCode).toBe(200);
  return { owner, orgId, auction, base };
}

const openLot = async (browser: Awaited<ReturnType<typeof signUp>>['browser'], base: string) =>
  (await browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>().snapshot.lot!;

const snapshotOf = async (browser: Awaited<ReturnType<typeof signUp>>['browser'], base: string) =>
  (await browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>().snapshot;

// Waits for auto-bidding, which runs after the call that triggered it returns, to settle
async function settled(browser: Awaited<ReturnType<typeof signUp>>['browser'], base: string) {
  let last = -1;
  for (let i = 0; i < 100; i++) {
    const snapshot = await snapshotOf(browser, base);
    if (snapshot.seq === last) return snapshot;
    last = snapshot.seq;
    await sleep(60);
  }
  throw new Error('Auto-bidding did not settle');
}

// Where two ceilings end up under the rules: the higher ceiling leads at one step past the lower
function expectedFinish(base: number, low: number, increments: IncrementBand[]) {
  let price = base;
  while (nextBid(price, increments) <= low) price = nextBid(price, increments);
  return nextBid(price, increments);
}

describe('auto-bid', () => {
  it('bids for a team up to its ceiling, and the higher ceiling wins one step above the lower', async () => {
    const { owner, auction, base } = await started();
    const lot = await openLot(owner.browser, base);
    const [a, b] = auction.franchises;
    const { increments } = auction.rules;
    let low = lot.basePrice;
    for (let i = 0; i < 6; i++) low = nextBid(low, increments);
    const high = nextBid(nextBid(nextBid(low, increments), increments), increments);

    expect(
      await live.setAutoBid(owner.userId, { auctionId: auction.id, franchiseId: a!.id, max: low }),
    ).toEqual({ ok: true, max: low });
    expect(
      await live.setAutoBid(owner.userId, { auctionId: auction.id, franchiseId: b!.id, max: high }),
    ).toEqual({ ok: true, max: high });

    const after = await settled(owner.browser, base);
    expect(after.lot!.leaderId).toBe(b!.id);
    expect(after.lot!.price).toBe(expectedFinish(lot.basePrice, low, increments));

    // A human bid past the leader's ceiling is not answered beyond it
    const over = nextBid(after.lot!.price, increments);
    const third = auction.franchises[2]!;
    const human = await live.bid(owner.userId, {
      auctionId: auction.id,
      franchiseId: third.id,
      amount: over,
      requestId: requestId(),
    });
    expect(human.ok).toBe(true);
    const final = await settled(owner.browser, base);
    if (nextBid(over, increments) <= high) expect(final.lot!.leaderId).toBe(b!.id);
    else expect(final.lot!.leaderId).toBe(third.id);
    expect(final.lot!.price).toBeLessThanOrEqual(Math.max(high, over));
  });

  it('forgets every ceiling when the lot closes, and refuses one for a closed lot', async () => {
    const { owner, auction, base } = await started();
    await openLot(owner.browser, base);
    const team = auction.franchises[0]!;
    await live.setAutoBid(owner.userId, { auctionId: auction.id, franchiseId: team.id, max: 1e9 });
    await settled(owner.browser, base);
    expect(await live.autoBidOf(auction.id, team.id)).toBe(1e9);

    await owner.browser.post(`${base}/live/sold`);
    expect(await live.autoBidOf(auction.id, team.id)).toBeNull();
    expect(
      await live.setAutoBid(owner.userId, {
        auctionId: auction.id,
        franchiseId: team.id,
        max: 1e9,
      }),
    ).toMatchObject({ ok: false });
  });
});

describe('sealed bids', () => {
  it('hides amounts, lets a team revise, and sells to the highest bid, earliest first on a tie', async () => {
    const { owner, auction, base } = await started('sealed');
    const lot = await openLot(owner.browser, base);
    const [a, b, c] = auction.franchises;
    const seal = (franchiseId: string, amount: number) =>
      live.bid(owner.userId, {
        auctionId: auction.id,
        franchiseId,
        amount,
        requestId: requestId(),
      });

    expect(await seal(a!.id, lot.basePrice - 1)).toMatchObject({ ok: false, code: 'below_base' });
    expect(await seal(a!.id, lot.basePrice * 3)).toMatchObject({ ok: true, sealed: true });
    expect(await seal(b!.id, lot.basePrice * 5)).toMatchObject({ ok: true });
    expect(await seal(b!.id, lot.basePrice * 4)).toMatchObject({ ok: true });
    expect(await seal(c!.id, lot.basePrice * 4)).toMatchObject({ ok: true });

    const during = await snapshotOf(owner.browser, base);
    expect(during.format).toBe('sealed');
    expect(during.lot).toMatchObject({ price: lot.basePrice, leaderId: null, sealedCount: 3 });
    // Open-format bids and auto-bids have no place in a sealed lot
    expect(
      await live.setAutoBid(owner.userId, { auctionId: auction.id, franchiseId: a!.id, max: 1e9 }),
    ).toMatchObject({ ok: false });

    const sold = (await owner.browser.post(`${base}/live/sold`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(sold.lastResult).toMatchObject({
      type: 'sold',
      franchiseId: b!.id,
      price: lot.basePrice * 4,
    });
    expect(sold.teams[b!.id]!.purse).toBe(auction.rules.purse - lot.basePrice * 4);
  });

  it('keeps sealed bids through a total loss of Redis', async () => {
    const { owner, auction, base } = await started('sealed');
    const lot = await openLot(owner.browser, base);
    const [a, b] = auction.franchises;
    await live.bid(owner.userId, {
      auctionId: auction.id,
      franchiseId: a!.id,
      amount: lot.basePrice * 2,
      requestId: requestId(),
    });
    await live.bid(owner.userId, {
      auctionId: auction.id,
      franchiseId: b!.id,
      amount: lot.basePrice * 3,
      requestId: requestId(),
    });

    // Let the worker write the events, then lose everything Redis held for the auction
    await sleep(400);
    const redis = t.app.get(RedisService).client;
    await redis.del(
      `live:{${auction.id}}`,
      `live:{${auction.id}}:teams`,
      `live:{${auction.id}}:sealed`,
    );

    const rebuilt = await snapshotOf(owner.browser, base);
    expect(rebuilt).toMatchObject({ phase: 'paused', recovered: true, format: 'sealed' });
    expect(rebuilt.lot!.sealedCount).toBe(2);
    const sold = (await owner.browser.post(`${base}/live/sold`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(sold.lastResult).toMatchObject({ franchiseId: b!.id, price: lot.basePrice * 3 });
  });
});

describe('a complete auction', () => {
  it('runs from setup to the final report and its spreadsheet export', async () => {
    const { owner, auction, base } = await started();
    const [a, b] = auction.franchises;
    const prices: number[] = [];

    for (let i = 0; i < 4; i++) {
      const lot = await openLot(owner.browser, base);
      if (i === 3) {
        await owner.browser.post(`${base}/live/unsold`);
        continue;
      }
      const team = i % 2 === 0 ? a! : b!;
      const ack = await live.bid(owner.userId, {
        auctionId: auction.id,
        franchiseId: team.id,
        amount: lot.basePrice,
        requestId: requestId(),
      });
      expect(ack.ok).toBe(true);
      prices.push(lot.basePrice);
      expect((await owner.browser.post(`${base}/live/sold`)).statusCode).toBe(200);
    }
    expect((await owner.browser.post(`${base}/live/end`)).statusCode).toBe(200);

    // Bids reach PostgreSQL through the event writer, so the bid count catches up shortly after
    let report!: AuctionReport;
    for (let i = 0; i < 50; i++) {
      const response = await owner.browser.get(`${base}/report`);
      expect(response.statusCode).toBe(200);
      report = response.json<{ report: AuctionReport }>().report;
      if (report.totals.bids >= 3) break;
      await sleep(50);
    }
    expect(report.auction.status).toBe('completed');
    expect(report.totals).toMatchObject({
      players: 168,
      sold: 3,
      unsold: 1,
      available: 164,
      spent: prices.reduce((sum, price) => sum + price, 0),
    });
    expect(report.totals.bids).toBeGreaterThanOrEqual(3);
    const teamA = report.teams.find((team) => team.id === a!.id)!;
    expect(teamA.squad).toHaveLength(2);
    expect(teamA.purseRemaining).toBe(auction.rules.purse - teamA.spent);
    expect(report.topBuys[0]!.price).toBe(Math.max(...prices));
    expect(report.unsold).toHaveLength(1);

    const csv = await owner.browser.get(`${base}/report.csv`);
    expect(csv.statusCode).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toMatch(/attachment; filename=".+-results\.csv"/);
    const lines = csv.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toBe(
      '"Team","Lot","Player","Role","Country","Overseas","Base price (INR)","Price (INR)"',
    );
    expect(lines).toHaveLength(1 + 3 + 1);
    expect(lines.at(-1)).toMatch(/^"Unsold",/);
  });

  it('keeps a viewer of another league out of the report', async () => {
    const { base } = await started();
    const stranger = await signUp(t);
    expect((await stranger.browser.get(`${base}/report`)).statusCode).toBe(404);
    expect((await stranger.browser.get(`${base}/report.csv`)).statusCode).toBe(404);
  });
});
