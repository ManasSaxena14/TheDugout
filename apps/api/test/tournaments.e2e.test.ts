import { randomBytes, randomUUID } from 'node:crypto';
import type { AuctionDetail, LiveSnapshot, MatchDetail, TournamentDetail } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { type Browser, signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;

beforeAll(async () => {
  t = await startTestApp();
  live = t.app.get(LiveService);
});

afterAll(async () => {
  await t?.close();
});

// An auction planned with a tournament, run until three teams have a player each, then ended
async function finishedAuction(plan: Record<string, unknown>) {
  const host = await signUp(t);
  const org = await host.browser.post('/api/orgs', { name: 'Cup League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Cup ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
    tournament: plan,
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  expect(auction.tournament).toMatchObject({ status: 'planned' });
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;

  const before = (await host.browser.get(`${base}/tournament`)).json<{
    tournament: TournamentDetail;
  }>().tournament;
  expect(before.matches).toHaveLength(0);
  expect(before.waitingFor).toMatch(/auction ends/);

  await host.browser.post(`${base}/status`, { status: 'ready', expectedVersion: auction.version });
  expect((await host.browser.post(`${base}/live/start`)).statusCode).toBe(200);
  const buyers = auction.franchises.slice(0, 3);
  for (const team of buyers) {
    const lot = (await host.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot.lot!;
    const ack = await live.bid(host.userId, {
      auctionId: auction.id,
      franchiseId: team.id,
      amount: lot.basePrice,
      requestId: randomBytes(9).toString('base64url'),
    });
    expect(ack.ok).toBe(true);
    await host.browser.post(`${base}/live/sold`);
  }
  expect((await host.browser.post(`${base}/live/end`)).statusCode).toBe(200);
  return { host, orgId, auction, base, buyers };
}

const record = (browser: Browser, url: string, body: Record<string, unknown>) =>
  browser.post(`${url}/events`, { clientId: randomUUID(), payload: {}, ...body });

describe('tournaments', () => {
  it('draws the fixtures once the auction ends, for the teams that bought players', async () => {
    const { host, base, buyers } = await finishedAuction({ format: 'league', legs: 2 });
    const first = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(first.status).toBe('scheduled');
    expect(first.canScore).toBe(true);
    expect(first.teams.map((team) => team.franchiseId).sort()).toEqual(
      buyers.map((team) => team.id).sort(),
    );
    // Three teams, home and away: six matches, the cricket default of twenty overs
    expect(first.matches).toHaveLength(6);
    expect(first.plan.length.overs).toBe(20);
    // Opening it again does not draw a second schedule
    const again = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(again.matches.map((m) => m.id)).toEqual(first.matches.map((m) => m.id));
  });

  it('lets only the host score, once per event, in order, with undo', async () => {
    const { host, base, auction } = await finishedAuction({
      format: 'league_knockout',
      playoffTeams: 2,
    });
    const tournament = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(tournament.matches.map((m) => m.stage)).toEqual([
      'league',
      'league',
      'league',
      'playoff',
    ]);
    const final = tournament.matches[3]!;
    expect(final.home.label).toBe('1st in the league');

    // Someone else in the league can follow the match but not score it
    const viewer = await signUp(t);
    expect(
      (await viewer.browser.post(`/api/rooms/${auction.joinCode}/join`, { displayName: 'Viewer' }))
        .statusCode,
    ).toBeLessThan(300);
    const first = tournament.matches[0]!;
    const url = `${base}/tournament/matches/${first.id}`;
    expect((await viewer.browser.get(url)).statusCode).toBe(200);
    expect(
      (await record(viewer.browser, url, { type: 'match_started', expectedSeq: 0 })).statusCode,
    ).toBe(403);

    // The same event sent twice is recorded once; one written on a stale view is refused
    const clientId = randomUUID();
    const started = await record(host.browser, url, {
      clientId,
      type: 'match_started',
      expectedSeq: 0,
    });
    expect(started.statusCode, started.body).toBe(200);
    const repeat = await record(host.browser, url, {
      clientId,
      type: 'match_started',
      expectedSeq: 0,
    });
    expect(repeat.json<{ match: MatchDetail }>().match.match.seq).toBe(1);
    expect(
      (await record(host.browser, url, { type: 'match_abandoned', expectedSeq: 0 })).statusCode,
    ).toBe(409);

    const win = (winnerId: string, seq: number) => ({
      type: 'match_ended',
      expectedSeq: seq,
      payload: { outcome: 'win', winnerId, summary: 'Won by 10 runs' },
    });
    expect((await record(host.browser, url, win(first.home.franchiseId!, 1))).statusCode).toBe(200);
    // Taken back, and decided the other way
    expect((await record(host.browser, url, { type: 'undo', expectedSeq: 2 })).statusCode).toBe(
      200,
    );
    const undone = (await host.browser.get(url)).json<{ match: MatchDetail }>().match;
    expect(undone.match).toMatchObject({ status: 'live', result: null, seq: 3 });
    expect((await record(host.browser, url, win(first.away.franchiseId!, 3))).statusCode).toBe(200);

    // The rest of the league, then the final fills in from the table
    for (const match of tournament.matches.slice(1, 3)) {
      const matchUrl = `${base}/tournament/matches/${match.id}`;
      await record(host.browser, matchUrl, { type: 'match_started', expectedSeq: 0 });
      await record(host.browser, matchUrl, win(match.home.franchiseId!, 1));
    }
    const decided = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    const filled = decided.matches[3]!;
    expect(filled.home.franchiseId).not.toBeNull();
    expect(filled.away.franchiseId).not.toBeNull();

    const finalUrl = `${base}/tournament/matches/${filled.id}`;
    await record(host.browser, finalUrl, { type: 'match_started', expectedSeq: 0 });
    // The final has started with the league's top two, so a league result is now fixed
    const lastLeague = `${base}/tournament/matches/${tournament.matches[2]!.id}`;
    const late = await record(host.browser, lastLeague, { type: 'undo', expectedSeq: 2 });
    expect(late.statusCode, late.body).toBe(409);
    expect(late.body).toMatch(/Match 4 has already started/);
    // A knockout match is never abandoned, and a result needs words
    expect(
      (await record(host.browser, finalUrl, { type: 'match_abandoned', expectedSeq: 1 }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await record(host.browser, finalUrl, {
          ...win(filled.home.franchiseId!, 1),
          payload: { outcome: 'win', winnerId: filled.home.franchiseId, summary: '  ' },
        })
      ).statusCode,
    ).toBe(400);
    const tied = await record(host.browser, finalUrl, {
      type: 'match_ended',
      expectedSeq: 1,
      payload: { outcome: 'tie', winnerId: null, summary: 'Tied' },
    });
    expect(tied.statusCode).toBe(400);
    expect(
      (await record(host.browser, finalUrl, win(filled.home.franchiseId!, 1))).statusCode,
    ).toBe(200);
    const done = (await host.browser.get(`${base}/tournament`)).json<{
      tournament: TournamentDetail;
    }>().tournament;
    expect(done.status).toBe('completed');
  });

  it('adds a tournament to an auction created without one, for the host only', async () => {
    const host = await signUp(t);
    const org = await host.browser.post('/api/orgs', { name: 'Late Cup' });
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Late ${randomBytes(3).toString('hex')}`,
      presetId: 'sample-league',
    });
    const auction = created.json<{ auction: AuctionDetail }>().auction;
    expect(auction.tournament).toBeNull();
    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    const added = await host.browser.post(`${base}/tournament`, { format: 'knockout' });
    expect(added.statusCode, added.body).toBe(201);
    expect((await host.browser.post(`${base}/tournament`, { format: 'league' })).statusCode).toBe(
      409,
    );
    expect(
      (await host.browser.get(base)).json<{ auction: AuctionDetail }>().auction.tournament,
    ).not.toBeNull();
  });
});
