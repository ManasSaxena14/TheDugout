import { randomBytes } from 'node:crypto';
import {
  type AuctionDetail,
  type BidAck,
  type LiveEventRecord,
  type LiveSnapshot,
  nextBid,
  type ReconcileReport,
} from '@thedugout/shared';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveStore } from '../src/live/live-store.js';
import { LiveService } from '../src/live/live.service.js';
import { PersistenceWorker } from '../src/live/persistence.worker.js';
import { RedisService } from '../src/redis/redis.service.js';
import type { Browser } from './support/app.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;
let worker: PersistenceWorker;
let store: LiveStore;

beforeAll(async () => {
  t = await startTestApp({
    LIVE_OPEN_MS: '120000',
    LIVE_EXTEND_MS: '1500',
    LIVE_WORKER_INTERVAL_MS: '30',
    LIVE_RETRY_IDLE_MS: '60',
    LIVE_MAX_DELIVERIES: '3',
    LIVE_SNAPSHOT_EVERY: '5',
  });
  live = t.app.get(LiveService);
  worker = t.app.get(PersistenceWorker);
  store = t.app.get(LiveStore);
});

afterAll(async () => {
  await t?.close();
});

const requestId = () => randomBytes(9).toString('base64url');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function running() {
  const owner = await signUp(t);
  const org = await owner.browser.post('/api/orgs', { name: 'Events League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const base = `/api/orgs/${orgId}/auctions`;
  const created = await owner.browser.post(base, {
    name: `Events ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
  });
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  await owner.browser.post(`${base}/${auction.id}/status`, {
    status: 'ready',
    expectedVersion: auction.version,
  });
  const actor = { userId: owner.userId, orgId, role: 'owner' as const };
  await live.start(actor, auction.id);
  return {
    owner,
    orgId,
    auction,
    actor,
    base: `${base}/${auction.id}`,
    teams: auction.franchises.map((x) => x.id),
  };
}

// Waits until the worker has written everything the stream holds, and has finished the pass that
// wrote it: a snapshot is saved after the last event, while the pass still holds its lock
async function persisted(auctionId: string) {
  for (let i = 0; i < 200; i++) {
    await worker.drain(auctionId);
    if (
      (await store.streamLength(auctionId)) === 0 &&
      (await store.pendingCount(auctionId)) === 0 &&
      (await store.acquireDrain(auctionId, 'test-settled', 1_000))
    ) {
      await store.releaseDrain(auctionId, 'test-settled');
      return;
    }
    await sleep(20);
  }
  throw new Error('The worker did not catch up');
}

async function sql<T extends object>(orgId: string, text: string, params: unknown[]) {
  const client = await t.db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.org_id', $1, true)`, [orgId]);
    const result = await client.query<T>(text, params);
    await client.query('COMMIT');
    return result.rows;
  } finally {
    client.release();
  }
}

const bid = (userId: string, auctionId: string, franchiseId: string, amount: number) =>
  live.bid(userId, { auctionId, franchiseId, amount, requestId: requestId() });

const snapshotOf = async (owner: Browser, base: string) =>
  (await owner.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>().snapshot;

// One full lot: open, two bids, sold
async function playLot(ctx: Awaited<ReturnType<typeof running>>) {
  const opened = await live.nextLot(ctx.actor, ctx.auction.id);
  const price = opened.lot!.basePrice;
  await bid(ctx.owner.userId, ctx.auction.id, ctx.teams[0]!, price);
  await bid(
    ctx.owner.userId,
    ctx.auction.id,
    ctx.teams[1]!,
    nextBid(price, ctx.auction.rules.increments),
  );
  await live.closeNow(ctx.actor, ctx.auction.id, false);
  return opened.lot!;
}

describe('event log', () => {
  it('copies every event into PostgreSQL, in order, and empties the stream', async () => {
    const ctx = await running();
    const lot = await playLot(ctx);
    await persisted(ctx.auction.id);

    const rows = await sql<{ seq: number; type: string }>(
      ctx.orgId,
      'SELECT seq, type FROM auction_events WHERE auction_id = $1 ORDER BY seq',
      [ctx.auction.id],
    );
    expect(rows.map((r) => r.type)).toEqual(['open', 'bid', 'bid', 'sold']);
    expect(rows.map((r) => r.seq)).toEqual([1, 2, 3, 4]);
    const bids = await sql<{ n: string }>(
      ctx.orgId,
      'SELECT count(*) AS n FROM bids WHERE auction_id = $1',
      [ctx.auction.id],
    );
    expect(bids[0]!.n).toBe('2');
    expect(await store.streamLength(ctx.auction.id)).toBe(0);

    const history = (await ctx.owner.browser.get(`${ctx.base}/live/events?after=1&limit=2`)).json<{
      events: LiveEventRecord[];
    }>().events;
    expect(history.map((e) => e.seq)).toEqual([2, 3]);
    expect(history[0]).toMatchObject({ type: 'bid', payload: { player: lot.playerId } });
  });

  it('writes the same event twice without a second charge or a second row', async () => {
    const ctx = await running();
    const lot = await playLot(ctx);
    await persisted(ctx.auction.id);
    const before = await sql<{ n: string; total: string }>(
      ctx.orgId,
      `SELECT (SELECT count(*) FROM auction_events WHERE auction_id = $1) AS n,
              (SELECT sum(amount) FROM purse_ledger WHERE auction_id = $1 AND account = 'purse' AND franchise_id = $2) AS total`,
      [ctx.auction.id, ctx.teams[1]],
    );

    // The very same sale arrives again, as it would after a retry
    const redis = t.app.get(RedisService).client;
    await redis.xadd(
      `live:{${ctx.auction.id}}:events`,
      '*',
      'type',
      'sold',
      'seq',
      '4',
      'player',
      lot.playerId,
      'team',
      ctx.teams[1]!,
      'amount',
      String(lot.basePrice * 2),
      'overseas',
      lot.overseas ? '1' : '0',
      'at',
      String(Date.now()),
    );
    await persisted(ctx.auction.id);
    const after = await sql<{ n: string; total: string }>(
      ctx.orgId,
      `SELECT (SELECT count(*) FROM auction_events WHERE auction_id = $1) AS n,
              (SELECT sum(amount) FROM purse_ledger WHERE auction_id = $1 AND account = 'purse' AND franchise_id = $2) AS total`,
      [ctx.auction.id, ctx.teams[1]],
    );
    expect(after[0]).toEqual(before[0]);
  });

  it('picks up an event a crashed node had read but not written', async () => {
    const ctx = await running();
    // Hold the background worker off, so the only reader is the node that is about to die
    const hold = 'test-hold';
    // The worker may be mid-drain from the auction starting; wait for it to let go
    let held = false;
    for (let i = 0; i < 50 && !held; i++) {
      held = await store.acquireDrain(ctx.auction.id, hold, 10_000);
      if (!held) await sleep(20);
    }
    expect(held).toBe(true);
    await live.nextLot(ctx.actor, ctx.auction.id);
    // A node reads the entry and dies before acknowledging it
    const taken = await store.readNew(ctx.auction.id, 'node-that-died', 10);
    expect(taken).toHaveLength(1);
    expect(await store.pendingCount(ctx.auction.id)).toBe(1);
    await store.releaseDrain(ctx.auction.id, hold);

    await persisted(ctx.auction.id);
    const rows = await sql<{ type: string }>(
      ctx.orgId,
      'SELECT type FROM auction_events WHERE auction_id = $1',
      [ctx.auction.id],
    );
    expect(rows.map((r) => r.type)).toEqual(['open']);
  });

  it('sets an entry that keeps failing aside, without blocking the ones behind it', async () => {
    const ctx = await running();
    const redis = t.app.get(RedisService).client;
    const key = `live:{${ctx.auction.id}}:events`;
    // Not a valid event: no sequence number
    await redis.xadd(key, '*', 'type', 'bid', 'player', 'nobody', 'at', String(Date.now()));
    await live.nextLot(ctx.actor, ctx.auction.id);

    for (let i = 0; i < 40 && (await store.deadLetterCount(ctx.auction.id)) === 0; i++) {
      await sleep(40);
      await worker.drain(ctx.auction.id);
    }
    await persisted(ctx.auction.id);
    expect(await store.deadLetterCount(ctx.auction.id)).toBe(1);
    const rows = await sql<{ type: string }>(
      ctx.orgId,
      'SELECT type FROM auction_events WHERE auction_id = $1',
      [ctx.auction.id],
    );
    expect(rows.map((r) => r.type)).toEqual(['open']);
  });

  it('adopts a room that was running before the event log existed', async () => {
    const ctx = await running();
    // Make the room look like one started by the previous version: no group, not on the active list
    const redis = t.app.get(RedisService).client;
    await redis.srem('live:active', ctx.auction.id);
    await redis.del(`live:{${ctx.auction.id}}:events`);

    await live.nextLot(ctx.actor, ctx.auction.id);
    await persisted(ctx.auction.id);
    const rows = await sql<{ type: string }>(
      ctx.orgId,
      'SELECT type FROM auction_events WHERE auction_id = $1',
      [ctx.auction.id],
    );
    expect(rows.map((r) => r.type)).toEqual(['open']);
  });

  it('saves snapshots as the log grows, and replaying from one matches replaying everything', async () => {
    const ctx = await running();
    for (let i = 0; i < 3; i++) await playLot(ctx);
    await persisted(ctx.auction.id);
    const snapshots = await sql<{ seq: number }>(
      ctx.orgId,
      'SELECT seq FROM auction_snapshots WHERE auction_id = $1 ORDER BY seq',
      [ctx.auction.id],
    );
    expect(snapshots.length).toBeGreaterThan(0);
    const report = (
      await ctx.owner.browser.get(`${ctx.base}/live/reconcile`)
    ).json<ReconcileReport>();
    expect(report).toMatchObject({ ok: true, differences: [], deadLetters: 0 });
    expect(report.redisSeq).toBe(report.loggedSeq);
  });
});

describe('recovery', () => {
  it('rebuilds a lot in progress after Redis loses everything, and waits for the auctioneer', async () => {
    const ctx = await running();
    await playLot(ctx);
    const opened = await live.nextLot(ctx.actor, ctx.auction.id);
    const price = opened.lot!.basePrice;
    await bid(ctx.owner.userId, ctx.auction.id, ctx.teams[2]!, price);
    const raised = nextBid(price, ctx.auction.rules.increments);
    await bid(ctx.owner.userId, ctx.auction.id, ctx.teams[3]!, raised);
    await persisted(ctx.auction.id);
    const before = await snapshotOf(ctx.owner.browser, ctx.base);

    // Redis is wiped: room, teams and the stream itself
    const redis = t.app.get(RedisService).client;
    const prefix = `live:{${ctx.auction.id}}`;
    await redis.del(prefix, `${prefix}:teams`, `${prefix}:events`, `${prefix}:retries`);
    await redis.zrem('live:deadlines', ctx.auction.id);

    const after = await snapshotOf(ctx.owner.browser, ctx.base);
    expect(after.phase).toBe('paused');
    expect(after.recovered).toBe(true);
    expect(after.lot).toMatchObject({
      playerId: opened.lot!.playerId,
      price: raised,
      leaderId: ctx.teams[3],
    });
    expect(after.seq).toBe(before.seq);
    expect(after.teams).toEqual(before.teams);
    expect(after.lastResult).toMatchObject({ type: 'sold' });

    // Bidding is refused until the auctioneer confirms
    expect(
      await bid(
        ctx.owner.userId,
        ctx.auction.id,
        ctx.teams[4]!,
        nextBid(raised, ctx.auction.rules.increments),
      ),
    ).toMatchObject({ ok: false, code: 'not_open' });

    const resumed = await ctx.owner.browser.post(`${ctx.base}/live/resume`);
    expect(resumed.statusCode, resumed.body).toBe(200);
    const next = nextBid(raised, ctx.auction.rules.increments);
    const ack = (await bid(ctx.owner.userId, ctx.auction.id, ctx.teams[4]!, next)) as Extract<
      BidAck,
      { ok: true }
    >;
    expect(ack.ok).toBe(true);
    expect(ack.seq).toBe(before.seq + 2);
    await ctx.owner.browser.post(`${ctx.base}/live/sold`);
    await persisted(ctx.auction.id);

    // No sequence number was ever reused, and the books agree
    const seqs = await sql<{ seq: number }>(
      ctx.orgId,
      'SELECT seq FROM auction_events WHERE auction_id = $1 ORDER BY seq',
      [ctx.auction.id],
    );
    expect(seqs.map((r) => r.seq)).toEqual(Array.from({ length: seqs.length }, (_, i) => i + 1));
    const report = (
      await ctx.owner.browser.get(`${ctx.base}/live/reconcile`)
    ).json<ReconcileReport>();
    expect(report).toMatchObject({ ok: true, differences: [] });
  });

  it('keeps every persisted event when the room is rebuilt, whenever the loss happens', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom('next', 'bid', 'bid', 'sold', 'unsold', 'wipe'), {
          minLength: 4,
          maxLength: 24,
        }),
        async (steps) => {
          const ctx = await running();
          let turn = 0;
          for (const step of steps) {
            const snap = await snapshotOf(ctx.owner.browser, ctx.base);
            try {
              if (step === 'next') await live.nextLot(ctx.actor, ctx.auction.id);
              else if (step === 'sold') await live.closeNow(ctx.actor, ctx.auction.id, false);
              else if (step === 'unsold') await live.closeNow(ctx.actor, ctx.auction.id, true);
              else if (step === 'bid' && snap.lot) {
                const amount = snap.lot.leaderId
                  ? nextBid(snap.lot.price, ctx.auction.rules.increments)
                  : snap.lot.price;
                await bid(
                  ctx.owner.userId,
                  ctx.auction.id,
                  ctx.teams[turn++ % ctx.teams.length]!,
                  amount,
                );
              } else if (step === 'wipe') {
                await persisted(ctx.auction.id);
                const redis = t.app.get(RedisService).client;
                const prefix = `live:{${ctx.auction.id}}`;
                await redis.del(prefix, `${prefix}:teams`, `${prefix}:events`);
                await redis.zrem('live:deadlines', ctx.auction.id);
                // Whatever state the room was in, it comes back paused or idle, never lost
                const back = await snapshotOf(ctx.owner.browser, ctx.base);
                expect(back.seq).toBe(snap.seq);
                if (back.lot) await ctx.owner.browser.post(`${ctx.base}/live/resume`);
              }
            } catch (error) {
              expect((error as { code?: string }).code).toBe('conflict');
            }
          }
          await persisted(ctx.auction.id);
          const report = (
            await ctx.owner.browser.get(`${ctx.base}/live/reconcile`)
          ).json<ReconcileReport>();
          expect(report.differences).toEqual([]);
          expect(report.ok).toBe(true);
        },
      ),
      { numRuns: 8 },
    );
  }, 240_000);
});

describe('undo', () => {
  it('takes back the latest sale: player, purse, squad and ledger all return', async () => {
    const ctx = await running();
    const lot = await playLot(ctx);
    const sold = await snapshotOf(ctx.owner.browser, ctx.base);
    const buyer = sold.lastResult!.franchiseId!;
    expect(sold.teams[buyer]!.squad).toBe(1);

    const undone = await ctx.owner.browser.post(`${ctx.base}/live/undo`);
    expect(undone.statusCode, undone.body).toBe(200);
    const after = undone.json<{ snapshot: LiveSnapshot }>().snapshot;
    expect(after.phase).toBe('idle');
    expect(after.lastResult).toBeNull();
    expect(after.teams[buyer]).toEqual({
      purse: ctx.auction.rules.purse,
      squad: 0,
      overseas: 0,
      coaches: 0,
    });

    await persisted(ctx.auction.id);
    const [player] = await sql<{ status: string; franchise_id: string | null }>(
      ctx.orgId,
      'SELECT status, franchise_id FROM players WHERE id = $1',
      [lot.playerId],
    );
    expect(player).toEqual({ status: 'available', franchise_id: null });
    const [books] = await sql<{ purse: string; legs: string }>(
      ctx.orgId,
      `SELECT sum(amount) FILTER (WHERE account = 'purse' AND franchise_id = $2)::text AS purse, sum(amount)::text AS legs
       FROM purse_ledger WHERE auction_id = $1`,
      [ctx.auction.id, buyer],
    );
    expect(books).toEqual({ purse: String(ctx.auction.rules.purse), legs: '0' });

    // Nothing left to undo, and the same player can be put up again
    expect((await ctx.owner.browser.post(`${ctx.base}/live/undo`)).statusCode).toBe(409);
    const again = await live.nextLot(ctx.actor, ctx.auction.id);
    expect(again.lot!.playerId).toBe(lot.playerId);
    const report = (
      await ctx.owner.browser.get(`${ctx.base}/live/reconcile`)
    ).json<ReconcileReport>();
    expect(report).toMatchObject({ ok: true, differences: [] });
  });

  it('only undoes the latest result, never an older one', async () => {
    const ctx = await running();
    await playLot(ctx);
    await live.nextLot(ctx.actor, ctx.auction.id);
    expect((await ctx.owner.browser.post(`${ctx.base}/live/undo`)).statusCode).toBe(409);
    await live.closeNow(ctx.actor, ctx.auction.id, true);
    expect((await ctx.owner.browser.post(`${ctx.base}/live/undo`)).statusCode).toBe(200);
    // Only one step back: the sale before it stays
    expect((await ctx.owner.browser.post(`${ctx.base}/live/undo`)).statusCode).toBe(409);
    const snap = await snapshotOf(ctx.owner.browser, ctx.base);
    expect(Object.values(snap.teams).reduce((sum, team) => sum + team.squad, 0)).toBe(1);
  });
});
