import { randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  type AuctionDetail,
  type BidAck,
  type JoinAck,
  LIVE_SOCKET_PATH,
  type LiveBidEvent,
  type LiveEventRecord,
  type LiveResult,
  type LiveSnapshot,
  readinessReportSchema,
} from '@leagueforge/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVED_BY_HEADER } from '../src/app.factory.js';
import { Lifecycle } from '../src/lifecycle/lifecycle.service.js';
import { APP_ORIGIN, signUp, startTestApp, type TestApp } from './support/app.js';
import { FakeNeonAuth } from './support/fake-neon-auth.js';

// Two API nodes of one deployment: the same database, the same Redis key prefix and the same
// sign-in provider, each with its own HTTP server, like two processes behind a load balancer.
const auth = new FakeNeonAuth();
const nodes: { t: TestApp; url: string }[] = [];
const sockets: Socket[] = [];

beforeAll(async () => {
  await auth.start();
  const prefix = `test:${randomBytes(4).toString('hex')}:`;
  for (const id of ['node-a', 'node-b']) {
    const t = await startTestApp(
      {
        NODE_ID: id,
        REDIS_KEY_PREFIX: prefix,
        SHUTDOWN_DRAIN_MS: '0',
        LIVE_OPEN_MS: '1200',
        LIVE_EXTEND_MS: '800',
      },
      { auth },
    );
    await t.app.listen(0, '127.0.0.1');
    const { port } = t.app.getHttpServer().address() as AddressInfo;
    nodes.push({ t, url: `http://127.0.0.1:${port}` });
  }
});

afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  for (const { t } of nodes) await t.close().catch(() => undefined);
  await auth.stop();
});

const requestId = () => randomBytes(9).toString('base64url');

function socketTo(url: string, token: string): Socket {
  const socket = connect(url, {
    path: LIVE_SOCKET_PATH,
    transports: ['websocket'],
    reconnection: false,
    auth: { token },
    extraHeaders: { origin: APP_ORIGIN },
  });
  sockets.push(socket);
  return socket;
}

async function joinRoom(socket: Socket, orgId: string, auctionId: string) {
  const ack = (await socket.timeout(3000).emitWithAck('join', { orgId, auctionId })) as JoinAck;
  expect(ack.ok, ack.message).toBe(true);
  return ack;
}

const next = <T>(socket: Socket, event: string, timeoutMs = 4000) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`No ${event} within ${timeoutMs} ms`)),
      timeoutMs,
    );
    socket.once(event, (payload: T) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

// An auction set up and started through node A, with a lot open
async function liveAuction() {
  const a = nodes[0]!.t;
  const owner = await signUp(a);
  const org = await owner.browser.post('/api/orgs', { name: 'Cluster League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Cluster ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
  });
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
  await owner.browser.post(`${base}/status`, { status: 'ready', expectedVersion: auction.version });
  expect((await owner.browser.post(`${base}/live/start`)).statusCode).toBe(200);
  return { owner, orgId, auction, base };
}

describe('several API nodes', () => {
  it('names the node that served each response', async () => {
    const served = [];
    for (const { t } of nodes) {
      const live = await t.app.inject({ method: 'GET', url: '/api/health/live' });
      expect(live.headers[SERVED_BY_HEADER]).toBe(live.json<{ node: string }>().node);
      served.push(live.headers[SERVED_BY_HEADER]);
    }
    expect(served).toEqual(['node-a', 'node-b']);
  });

  it('delivers a bid accepted on one node to viewers on the other', async () => {
    const { owner, orgId, auction, base } = await liveAuction();
    const [a, b] = nodes;

    const bidder = socketTo(a!.url, owner.browser.token!);
    const viewer = socketTo(b!.url, owner.browser.token!);
    await joinRoom(bidder, orgId, auction.id);
    await joinRoom(viewer, orgId, auction.id);

    const opened = next<LiveSnapshot>(viewer, 'live:state');
    const lot = (await owner.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot.lot!;
    expect((await opened).lot?.playerId).toBe(lot.playerId);

    const heard = next<LiveBidEvent>(viewer, 'live:bid');
    const team = auction.franchises[0]!.id;
    const ack = (await bidder.emitWithAck('bid', {
      auctionId: auction.id,
      franchiseId: team,
      amount: lot.basePrice,
      requestId: requestId(),
    })) as BidAck;
    expect(ack.ok).toBe(true);
    expect(await heard).toMatchObject({ leaderId: team, price: lot.basePrice });
  });

  it('hands its connections off and lets the other node finish the lot when it shuts down', async () => {
    const { owner, orgId, auction, base } = await liveAuction();
    const [a, b] = nodes;

    const onA = socketTo(a!.url, owner.browser.token!);
    const onB = socketTo(b!.url, owner.browser.token!);
    await joinRoom(onA, orgId, auction.id);
    await joinRoom(onB, orgId, auction.id);

    const lot = (await owner.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot.lot!;
    const team = auction.franchises[2]!.id;
    const ack = (await onA.emitWithAck('bid', {
      auctionId: auction.id,
      franchiseId: team,
      amount: lot.basePrice,
      requestId: requestId(),
    })) as BidAck;
    expect(ack.ok).toBe(true);

    // Draining: readiness fails at once, live connections are closed from the server side, and
    // new ones are refused so the client's retry lands elsewhere
    const moving = next<void>(onA, 'live:moving');
    const dropped = next<string>(onA, 'disconnect');
    await a!.t.app.get(Lifecycle).drain('test');
    await moving;
    expect(await dropped).toBe('io server disconnect');

    const ready = await a!.t.app.inject({ method: 'GET', url: '/api/health/ready' });
    expect(ready.statusCode).toBe(503);
    expect(readinessReportSchema.parse(ready.json())).toMatchObject({
      status: 'draining',
      node: 'node-a',
    });
    const refused = socketTo(a!.url, owner.browser.token!);
    await expect(next<Error>(refused, 'connect_error')).resolves.toBeInstanceOf(Error);

    // Node A goes away for good; node B's hammer still brings the lot down when the clock runs out
    const sold = next<{ result: LiveResult; snapshot: LiveSnapshot }>(onB, 'live:result', 6000);
    await a!.t.close();
    nodes.shift();
    const { result, snapshot } = await sold;
    expect(result).toMatchObject({ playerId: lot.playerId, franchiseId: team, type: 'sold' });
    expect(snapshot.teams[team]!.purse).toBe(auction.rules.purse - lot.basePrice);

    // Every event reaches PostgreSQL through node B's persistence worker
    const deadline = Date.now() + 15_000;
    let logged: LiveEventRecord[] = [];
    while (Date.now() < deadline) {
      const response = await b!.t.app.inject({
        method: 'GET',
        url: `${base}/live/events`,
        headers: { authorization: `Bearer ${owner.browser.token}` },
      });
      logged = response.json<{ events: LiveEventRecord[] }>().events;
      if (logged.at(-1)?.seq === snapshot.seq) break;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(logged.at(-1)?.seq).toBe(snapshot.seq);
    expect(logged.every((event, i) => i === 0 || event.seq === logged[i - 1]!.seq + 1)).toBe(true);
  }, 30_000);
});
