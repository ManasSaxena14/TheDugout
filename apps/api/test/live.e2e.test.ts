import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  type AuctionDetail,
  type BidAck,
  CRORE,
  type JoinAck,
  LAKH,
  LIVE_SOCKET_PATH,
  type LiveBidEvent,
  type LiveSnapshot,
  nextBid,
} from '@thedugout/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { RedisService } from '../src/redis/redis.service.js';
import type { Browser } from './support/app.js';
import { signUp, startTestApp, type TestApp, tokenFrom, waitForEmail } from './support/app.js';

let t: TestApp;
let live: LiveService;
let baseUrl: string;

beforeAll(async () => {
  t = await startTestApp({ LIVE_OPEN_MS: '1500', LIVE_EXTEND_MS: '1000' });
  live = t.app.get(LiveService);
  await t.app.listen(0, '127.0.0.1');
  const address = t.app.getHttpServer().address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await t?.close();
});

const requestId = () => randomBytes(9).toString('base64url');
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function addMember(owner: Browser, orgId: string, role: string) {
  const member = await signUp(t);
  await owner.post(`/api/orgs/${orgId}/invitations`, { email: member.email, role });
  const token = tokenFrom(
    await waitForEmail(t.mailbox, member.email, (m) => m.subject.includes('invited')),
  );
  expect((await member.browser.post('/api/invitations/accept', { token })).statusCode).toBe(200);
  return member;
}

// A league with a ready auction built from the sample preset, already started
async function runningAuction(body: Record<string, unknown> = { presetId: 'sample-league' }) {
  const owner = await signUp(t);
  const org = await owner.browser.post('/api/orgs', { name: 'Live Test League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Live ${randomBytes(3).toString('hex')}`,
    ...body,
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
  return { owner, orgId, auction, base };
}

async function start(browser: Browser, base: string, version: number) {
  expect(
    (await browser.post(`${base}/status`, { status: 'ready', expectedVersion: version }))
      .statusCode,
  ).toBe(200);
  const started = await browser.post(`${base}/live/start`);
  expect(started.statusCode, started.body).toBe(200);
  return started.json<{ snapshot: LiveSnapshot }>().snapshot;
}

async function openLot(browser: Browser, base: string) {
  const next = await browser.post(`${base}/live/next`);
  expect(next.statusCode, next.body).toBe(200);
  return next.json<{ snapshot: LiveSnapshot }>().snapshot;
}

const bid = (
  userId: string,
  auctionId: string,
  franchiseId: string,
  amount: number,
  id = requestId(),
) => live.bid(userId, { auctionId, franchiseId, amount, requestId: id });

describe('live auction', () => {
  it('starts only when ready and opens lots in order at the base price', async () => {
    const { owner, auction, base } = await runningAuction();
    expect((await owner.browser.post(`${base}/live/start`)).statusCode).toBe(409);

    const started = await start(owner.browser, base, auction.version);
    expect(started.phase).toBe('idle');
    expect(Object.values(started.teams)).toHaveLength(8);
    expect(Object.values(started.teams).every((team) => team.purse === auction.rules.purse)).toBe(
      true,
    );

    const first = await openLot(owner.browser, base);
    expect(first.phase).toBe('bidding');
    expect(first.lot).toMatchObject({ lot: 1, leaderId: null });
    expect(first.lot!.price).toBe(first.lot!.basePrice);
    expect((await owner.browser.post(`${base}/live/next`)).statusCode).toBe(409);
  });

  it('lets the auctioneer change the pace and what the room shows while it runs', async () => {
    const { owner, auction, base } = await runningAuction();
    const started = await start(owner.browser, base, auction.version);
    // The room starts with the server's clocks and the auction's own choices
    expect(started.settings).toEqual({
      bidSeconds: 1,
      openSeconds: 1.5,
      breakSeconds: 0,
      hideUpcoming: false,
      unsoldReturn: true,
    });

    const changed = await owner.browser.post(`${base}/live/settings`, {
      bidSeconds: 20,
      openSeconds: 30,
      hideUpcoming: true,
    });
    expect(changed.statusCode, changed.body).toBe(200);
    expect(changed.json<{ snapshot: LiveSnapshot }>().snapshot.settings).toMatchObject({
      bidSeconds: 20,
      openSeconds: 30,
      breakSeconds: 0,
      hideUpcoming: true,
    });

    // The next player gets the new opening clock, and a bid the new bid clock
    const lot = (await openLot(owner.browser, base)).lot!;
    expect(lot.deadline! - Date.now()).toBeGreaterThan(20_000);
    const team = auction.franchises[0]!;
    expect((await bid(owner.userId, auction.id, team.id, lot.basePrice)).ok).toBe(true);
    const after = (await owner.browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(after.lot!.deadline! - Date.now()).toBeGreaterThan(15_000);

    // Kept on the auction, so the room comes back the same after a restart
    const saved = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(saved.rules).toMatchObject({ bidSeconds: 20, openSeconds: 30, hideUpcoming: true });

    expect((await owner.browser.post(`${base}/live/settings`, {})).statusCode).toBe(400);
    expect((await owner.browser.post(`${base}/live/settings`, { bidSeconds: 1 })).statusCode).toBe(
      400,
    );
  });

  it('accepts only the next valid amount, in order, and never lets a team outbid itself', async () => {
    const { owner, auction, base } = await runningAuction();
    await start(owner.browser, base, auction.version);
    const { lot } = await openLot(owner.browser, base);
    const [a, b] = auction.franchises.map((team) => team.id);

    expect(await bid(owner.userId, auction.id, a!, lot!.basePrice + LAKH)).toMatchObject({
      ok: false,
      code: 'stale_amount',
    });
    expect(await bid(owner.userId, auction.id, a!, lot!.basePrice)).toMatchObject({ ok: true });
    expect(
      await bid(owner.userId, auction.id, a!, nextBid(lot!.basePrice, auction.rules.increments)),
    ).toMatchObject({ ok: false, code: 'already_leading' });
    const raised = nextBid(lot!.basePrice, auction.rules.increments);
    expect(await bid(owner.userId, auction.id, b!, raised)).toMatchObject({
      ok: true,
      price: raised,
    });

    const snapshot = (await owner.browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(snapshot.lot).toMatchObject({ price: raised, leaderId: b });
  });

  it('lets exactly one of many simultaneous bids at the same price win', async () => {
    const { owner, auction, base } = await runningAuction();
    const before = await start(owner.browser, base, auction.version);
    const { lot, seq } = await openLot(owner.browser, base);
    expect(seq).toBe(before.seq + 1);

    const attempts = Array.from({ length: 48 }, (_, i) =>
      bid(owner.userId, auction.id, auction.franchises[i % 8]!.id, lot!.basePrice),
    );
    const results = await Promise.all(attempts);
    const accepted = results.filter((result): result is Extract<BidAck, { ok: true }> => result.ok);
    expect(accepted).toHaveLength(1);
    expect(accepted[0]!.seq).toBe(seq + 1);
    // Losers were either beaten to the price, or were the winning team trying again
    const codes = new Set(results.flatMap((r) => (r.ok ? [] : [r.code])));
    expect([...codes].sort()).toEqual(['already_leading', 'stale_amount']);
  });

  it('keeps a long bidding war consistent when every team bids at once, round after round', async () => {
    const { owner, auction, base } = await runningAuction();
    await start(owner.browser, base, auction.version);
    const { lot, seq } = await openLot(owner.browser, base);
    const teams = auction.franchises.map((team) => team.id);

    let price = lot!.basePrice;
    let leader: string | null = null;
    const accepted: Extract<BidAck, { ok: true }>[] = [];
    for (let round = 0; round < 40; round++) {
      const amount: number = leader === null ? price : nextBid(price, auction.rules.increments);
      // Every team fires three bids at the same amount, as a burst of taps from many phones would
      const burst = teams.flatMap((team) =>
        [0, 1, 2].map(async () => ({
          team,
          ack: await bid(owner.userId, auction.id, team, amount),
        })),
      );
      const results = await Promise.all(burst);
      const won = results.filter((r) => r.ack.ok);
      expect(won).toHaveLength(1);
      const winner = won[0]!;
      expect((winner.ack as Extract<BidAck, { ok: true }>).price).toBe(amount);
      expect(winner.team).not.toBe(leader);
      accepted.push(winner.ack as Extract<BidAck, { ok: true }>);
      price = amount;
      leader = winner.team;
    }

    // One sequence number per accepted bid, with no gaps and none reused
    expect(accepted.map((ack) => ack.seq)).toEqual(
      Array.from({ length: 40 }, (_, i) => seq + 1 + i),
    );
    const snapshot = await live.snapshot(orgOf(base), auction.id);
    expect(snapshot!.lot).toMatchObject({ price, leaderId: leader });
    expect(snapshot!.seq).toBe(seq + 40);

    const sold = await owner.browser.post(`${base}/live/sold`);
    expect(sold.statusCode, sold.body).toBe(200);
    const after = sold.json<{ snapshot: LiveSnapshot }>().snapshot;
    expect(after.teams[leader!]!.purse).toBe(auction.rules.purse - price);
    expect(after.teams[leader!]!.squad).toBe(1);
  });

  it('answers a retried bid from its first result instead of applying it twice', async () => {
    const { owner, auction, base } = await runningAuction();
    await start(owner.browser, base, auction.version);
    const { lot } = await openLot(owner.browser, base);
    const id = requestId();
    const team = auction.franchises[0]!.id;

    const first = await bid(owner.userId, auction.id, team, lot!.basePrice, id);
    const retry = await bid(owner.userId, auction.id, team, lot!.basePrice, id);
    expect(first).toEqual(retry);
    expect(first.ok).toBe(true);
    const snapshot = await live.snapshot(orgOf(base), auction.id);
    expect(snapshot!.seq).toBe((first as { seq: number }).seq);
  });

  it('settles a sale into the pool, the squad and a balanced ledger', async () => {
    const { owner, orgId, auction, base } = await runningAuction();
    await start(owner.browser, base, auction.version);
    const { lot } = await openLot(owner.browser, base);
    const team = auction.franchises[2]!;
    await bid(owner.userId, auction.id, team.id, lot!.basePrice);

    const sold = await owner.browser.post(`${base}/live/sold`);
    expect(sold.statusCode, sold.body).toBe(200);
    const snapshot = sold.json<{ snapshot: LiveSnapshot }>().snapshot;
    expect(snapshot.phase).toBe('idle');
    expect(snapshot.lastResult).toMatchObject({
      type: 'sold',
      playerId: lot!.playerId,
      franchiseId: team.id,
      price: lot!.basePrice,
    });
    expect(snapshot.teams[team.id]).toEqual({
      purse: auction.rules.purse - lot!.basePrice,
      squad: 1,
      overseas: lot!.overseas ? 1 : 0,
      coaches: 0,
    });

    const detail = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(detail.pool.byStatus.sold).toBe(1);
    expect(detail.franchises.find((f) => f.id === team.id)).toMatchObject({
      purseRemaining: auction.rules.purse - lot!.basePrice,
      squadSize: 1,
    });
    const { rows } = await inTenant(
      orgId,
      'SELECT sum(amount)::bigint AS total, count(*) FILTER (WHERE kind = $2) AS settlements FROM purse_ledger WHERE auction_id = $1',
      [auction.id, 'settlement'],
    );
    expect(rows[0]).toEqual({ total: '0', settlements: '2' });
  });

  it('brings the hammer down on its own when the clock runs out', async () => {
    const { owner, auction, base } = await runningAuction();
    await start(owner.browser, base, auction.version);
    const { lot } = await openLot(owner.browser, base);
    await bid(owner.userId, auction.id, auction.franchises[1]!.id, lot!.basePrice);

    await sleep(1900);
    const snapshot = (await owner.browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(snapshot.phase).toBe('idle');
    expect(snapshot.lastResult).toMatchObject({
      type: 'sold',
      franchiseId: auction.franchises[1]!.id,
    });

    const { lot: second } = await openLot(owner.browser, base);
    await sleep(1900);
    const after = (await owner.browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(after.lastResult).toMatchObject({ type: 'unsold', playerId: second!.playerId });
  });

  it('enforces purse, squad and overseas limits inside the bid', async () => {
    const owner = await signUp(t);
    const org = await owner.browser.post('/api/orgs', { name: 'Limits League' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, { name: 'Limits' });
    const auction = created.json<{ auction: AuctionDetail }>().auction;
    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    for (const code of ['AAA', 'BBB', 'CCC']) {
      await owner.browser.post(`${base}/franchises`, {
        name: `Team ${code}`,
        code,
        primaryColor: '#112233',
        secondaryColor: '#445566',
      });
    }
    await owner.browser.post(`${base}/players/import`, {
      // Sets named by the organiser keep the order they were given in
      csv: 'Name,Role,Country,Capped,Base Price,Set\nFar Away,BAT,Australia,yes,50 L,One\nLocal One,BAT,India,no,60 L,One\nLocal Two,BOWL,India,no,1 Cr,One',
    });
    const rules = { ...auction.rules, purse: 1 * CRORE, squadMin: 1, squadMax: 1, overseasMax: 0 };
    const updated = await owner.browser.patch(base, { expectedVersion: 1, rules });
    expect(updated.statusCode, updated.body).toBe(200);
    const detail = updated.json<{ auction: AuctionDetail }>().auction;
    const [a, b, c] = detail.franchises.map((team) => team.id);
    await start(owner.browser, base, detail.version);

    // No overseas places at all
    const overseas = await openLot(owner.browser, base);
    expect(await bid(owner.userId, auction.id, a!, overseas.lot!.basePrice)).toMatchObject({
      ok: false,
      code: 'overseas_full',
    });
    await owner.browser.post(`${base}/live/unsold`);

    // Team A fills its only squad place
    const local = await openLot(owner.browser, base);
    await bid(owner.userId, auction.id, a!, local.lot!.basePrice);
    expect((await owner.browser.post(`${base}/live/sold`)).statusCode).toBe(200);

    const last = await openLot(owner.browser, base);
    expect(await bid(owner.userId, auction.id, a!, last.lot!.basePrice)).toMatchObject({
      ok: false,
      code: 'squad_full',
    });
    // B can spend its whole purse; C cannot go one step beyond it
    expect(await bid(owner.userId, auction.id, b!, 1 * CRORE)).toMatchObject({ ok: true });
    expect(
      await bid(owner.userId, auction.id, c!, nextBid(1 * CRORE, rules.increments)),
    ).toMatchObject({ ok: false, code: 'insufficient_purse' });
  });

  it('streams bids to everyone in the room and refuses bids for other teams', async () => {
    const { owner, orgId, auction, base } = await runningAuction();
    const viewer = await addMember(owner.browser, orgId, 'viewer');
    const teamOwner = await addMember(owner.browser, orgId, 'team_owner');
    const ownTeam = auction.franchises[0]!;
    await owner.browser.patch(`${base}/franchises/${ownTeam.id}`, {
      ownerUserId: teamOwner.userId,
    });
    await start(owner.browser, base, auction.version);

    const sockets: Socket[] = [];
    const join = async (browser: Browser) => {
      const socket = connect(baseUrl, {
        path: LIVE_SOCKET_PATH,
        transports: ['websocket'],
        auth: { token: browser.token },
        extraHeaders: { origin: 'http://localhost:5173' },
      });
      sockets.push(socket);
      const ack = (await socket.timeout(3000).emitWithAck('join', {
        orgId,
        auctionId: auction.id,
      })) as JoinAck;
      return { socket, ack };
    };

    try {
      const watcher = await join(viewer.browser);
      expect(watcher.ack).toMatchObject({ ok: true, canRun: false, biddableTeamIds: [] });
      const bidder = await join(teamOwner.browser);
      expect(bidder.ack.biddableTeamIds).toEqual([ownTeam.id]);

      const { lot } = await openLot(owner.browser, base);
      const heard = new Promise<LiveBidEvent>((resolve) =>
        watcher.socket.once('live:bid', resolve),
      );

      const otherTeam = (await bidder.socket.emitWithAck('bid', {
        auctionId: auction.id,
        franchiseId: auction.franchises[1]!.id,
        amount: lot!.basePrice,
        requestId: requestId(),
      })) as BidAck;
      expect(otherTeam).toMatchObject({ ok: false, code: 'not_allowed' });

      const placed = (await bidder.socket.emitWithAck('bid', {
        auctionId: auction.id,
        franchiseId: ownTeam.id,
        amount: lot!.basePrice,
        requestId: requestId(),
      })) as BidAck;
      expect(placed.ok).toBe(true);
      expect(await heard).toMatchObject({ leaderId: ownTeam.id, price: lot!.basePrice });

      const anonymous = connect(baseUrl, { path: LIVE_SOCKET_PATH, transports: ['websocket'] });
      sockets.push(anonymous);
      const refused = await new Promise<string>((resolve) =>
        anonymous.once('connect_error', (error) => resolve(error.message)),
      );
      expect(refused).toBe('unauthenticated');
    } finally {
      for (const socket of sockets) socket.disconnect();
    }
  });

  it('builds a room from a mode and the control room choices', async () => {
    const { owner, auction, base } = await runningAuction({
      presetId: 'sample-league',
      mode: 'small',
      franchiseCode: 'HWK',
      settings: { bidSeconds: 5, unsoldReturn: true, hideUpcoming: true, overseasMax: null },
    });
    expect(auction.mode).toBe('small');
    expect(auction.rules).toMatchObject({
      squadMin: 5,
      squadMax: 5,
      overseasMax: 5,
      bidSeconds: 5,
      unsoldReturn: true,
      hideUpcoming: true,
    });
    expect(auction.playerCount).toBe(60);
    expect(auction.franchises.find((team) => team.code === 'HWK')!.owner?.userId).toBe(
      owner.userId,
    );

    await start(owner.browser, base, auction.version);
    const opened = await openLot(owner.browser, base);
    const team = auction.franchises[0]!.id;
    // A new lot gives five seconds to read the player on top of the room's five-second clock
    expect(opened.lot!.deadline! - Date.now()).toBeGreaterThan(8000);
    const ack = await bid(owner.userId, auction.id, team, opened.lot!.basePrice);
    expect(ack.ok).toBe(true);

    // Bidders see only players already called when upcoming players are hidden
    const member = await addMember(owner.browser, orgOf(base), 'viewer');
    const seen = await member.browser.get(`${base}/players?limit=100`);
    expect(seen.statusCode, seen.body).toBe(200);
    const listed = seen.json<{ players: { status: string }[] }>().players;
    expect(listed.every((player) => player.status !== 'available')).toBe(true);
  });

  it('brings unsold players back for another round once the list runs out', async () => {
    const { owner, auction, base } = await runningAuction({
      presetId: 'sample-league',
      mode: 'small',
      settings: { unsoldReturn: true },
    });
    await start(owner.browser, base, auction.version);
    for (let lot = 0; lot < auction.playerCount; lot++) {
      await openLot(owner.browser, base);
      expect((await owner.browser.post(`${base}/live/unsold`)).statusCode).toBe(200);
    }
    const again = await openLot(owner.browser, base);
    expect(again.lot!.lot).toBeGreaterThan(0);
    expect(again.remainingLots).toBe(auction.playerCount);
  });

  it('refuses a team the league does not have', async () => {
    const owner = await signUp(t);
    const org = await owner.browser.post('/api/orgs', { name: 'Mode Test League' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: 'Wrong team',
      presetId: 'sample-league',
      mode: 'mini',
      franchiseCode: 'ZZZ',
    });
    expect(created.statusCode).toBe(400);
  });

  it('lets a full football squad sign one manager on top, and never a second', async () => {
    const { owner, auction, base } = await runningAuction({
      presetId: 'ucl-all-time',
      mode: 'small',
    });
    // Every size of football room holds a coach for each team and two more
    expect(auction.pool.byRole.coach).toBe(auction.franchises.length + 2);
    await start(owner.browser, base, auction.version);
    const team = auction.franchises[0]!.id;
    const redis = t.app.get(RedisService).client;
    await redis.hset(`live:{${auction.id}}:teams`, `s:${team}`, auction.rules.squadMax);

    let coachesSeen = 0;
    for (let i = 0; i < 80 && coachesSeen < 2; i++) {
      const { lot } = await openLot(owner.browser, base);
      const ack = await bid(owner.userId, auction.id, team, lot!.basePrice);
      if (lot!.role !== 'coach') {
        // With every player place filled, the last place is kept for the manager
        expect(ack).toMatchObject({
          ok: false,
          code: coachesSeen === 0 ? 'manager_only' : 'squad_full',
        });
      } else if (coachesSeen++ === 0) {
        expect(ack.ok).toBe(true);
        const sold = await owner.browser.post(`${base}/live/sold`);
        const after = sold.json<{ snapshot: LiveSnapshot }>().snapshot;
        expect(after.teams[team]).toMatchObject({ squad: auction.rules.squadMax, coaches: 1 });
        continue;
      } else {
        expect(ack).toMatchObject({ ok: false, code: 'coach_full' });
      }
      expect((await owner.browser.post(`${base}/live/unsold`)).statusCode).toBe(200);
    }
    expect(coachesSeen).toBe(2);
  });

  it('keeps enough purse back for the rest of the minimum squad', async () => {
    const { owner, auction, base } = await runningAuction();
    const started = await start(owner.browser, base, auction.version);
    expect(started.floor).toBeGreaterThan(0);
    const { lot } = await openLot(owner.browser, base);
    const team = auction.franchises[0]!.id;
    const redis = t.app.get(RedisService).client;
    // Exactly enough for this player plus the cheapest player for every other place, less one
    const reserve = (auction.rules.squadMin - 1) * started.floor;
    await redis.hset(`live:{${auction.id}}:teams`, `p:${team}`, reserve + lot!.basePrice - 1);
    expect(await bid(owner.userId, auction.id, team, lot!.basePrice)).toMatchObject({
      ok: false,
      code: 'purse_reserve',
    });
    await redis.hset(`live:{${auction.id}}:teams`, `p:${team}`, reserve + lot!.basePrice);
    expect((await bid(owner.userId, auction.id, team, lot!.basePrice)).ok).toBe(true);
  });

  it('puts only managers up once every football squad has its players', async () => {
    const { owner, auction, base } = await runningAuction({
      presetId: 'ucl-all-time',
      mode: 'small',
    });
    await start(owner.browser, base, auction.version);
    const redis = t.app.get(RedisService).client;
    for (const team of auction.franchises) {
      await redis.hset(`live:{${auction.id}}:teams`, `s:${team.id}`, auction.rules.squadMax);
    }
    for (let i = 0; i < 3; i++) {
      const { lot } = await openLot(owner.browser, base);
      expect(lot!.role).toBe('coach');
      expect((await owner.browser.post(`${base}/live/unsold`)).statusCode).toBe(200);
    }
  });

  it('rebuilds a running auction from PostgreSQL after Redis loses it', async () => {
    const { owner, auction, base } = await runningAuction();
    await start(owner.browser, base, auction.version);
    const { lot } = await openLot(owner.browser, base);
    const team = auction.franchises[3]!;
    await bid(owner.userId, auction.id, team.id, lot!.basePrice);
    await owner.browser.post(`${base}/live/sold`);

    const redis = t.app.get(RedisService).client;
    await redis.del(`live:{${auction.id}}`, `live:{${auction.id}}:teams`);

    const rebuilt = (await owner.browser.get(`${base}/live`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot;
    expect(rebuilt.phase).toBe('idle');
    expect(rebuilt.teams[team.id]).toEqual({
      purse: auction.rules.purse - lot!.basePrice,
      squad: 1,
      overseas: lot!.overseas ? 1 : 0,
      coaches: 0,
    });
    const next = await openLot(owner.browser, base);
    expect(next.lot!.lot).toBe(2);
  });
});

function orgOf(base: string) {
  return base.split('/')[3]!;
}

async function inTenant(orgId: string, sql: string, params: unknown[]) {
  const client = await t.db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.org_id', $1, true)`, [orgId]);
    const result = await client.query(sql, params);
    await client.query('COMMIT');
    return result;
  } finally {
    client.release();
  }
}
