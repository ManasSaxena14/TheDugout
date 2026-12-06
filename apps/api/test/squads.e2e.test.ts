import { randomBytes } from 'node:crypto';
import type { AuctionDetail, LineupsView, LiveSnapshot, TeamSheetView } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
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

async function league(owner: Awaited<ReturnType<typeof signUp>>) {
  const org = await owner.browser.post('/api/orgs', { name: 'Squad League' });
  return org.json<{ organization: { id: string } }>().organization.id;
}

describe('mega squads', () => {
  it('makes a mega squad at least 20 and at most 25 players', async () => {
    const owner = await signUp(t);
    const orgId = await league(owner);
    const made = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Mega ${randomBytes(3).toString('hex')}`,
      presetId: 'ipl-all-time',
      mode: 'mega',
    });
    expect(made.statusCode, made.body).toBe(201);
    expect(made.json<{ auction: AuctionDetail }>().auction.rules).toMatchObject({
      squadMin: 20,
      squadMax: 25,
    });
  });

  it("lists a league's teams best-followed first, and a team added by hand after them", async () => {
    const owner = await signUp(t);
    const orgId = await league(owner);
    const made = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Order ${randomBytes(3).toString('hex')}`,
      presetId: 'ipl-all-time',
      mode: 'mega',
    });
    expect(made.statusCode, made.body).toBe(201);
    const auction = made.json<{ auction: AuctionDetail }>().auction;
    expect(auction.franchises.slice(0, 4).map((team) => team.code)).toEqual([
      'MI',
      'CSK',
      'RCB',
      'KKR',
    ]);
    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    const added = await owner.browser.post(`${base}/franchises`, {
      name: 'Aardvark XI',
      code: 'AAX',
      primaryColor: '#112233',
      secondaryColor: '#445566',
    });
    expect(added.statusCode, added.body).toBe(201);
    const after = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    expect(after.franchises[0]!.code).toBe('MI');
    expect(after.franchises.at(-1)!.code).toBe('AAX');
  });

  it('only lets a player in the playing eleven captain the side', async () => {
    const owner = await signUp(t);
    const orgId = await league(owner);
    const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Captains ${randomBytes(3).toString('hex')}`,
      presetId: 'sample-league',
    });
    const auction = created.json<{ auction: AuctionDetail }>().auction;
    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    await owner.browser.post(`${base}/status`, {
      status: 'ready',
      expectedVersion: auction.version,
    });
    expect((await owner.browser.post(`${base}/live/start`)).statusCode).toBe(200);
    const team = auction.franchises[0]!;
    // Overseas places run out, so a player this team cannot take is passed over
    let bought = 0;
    for (let i = 0; bought < 12 && i < 60; i++) {
      const lot = (await owner.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
        .snapshot.lot!;
      const ack = await live.bid(owner.userId, {
        auctionId: auction.id,
        franchiseId: team.id,
        amount: lot.basePrice,
        requestId: randomBytes(9).toString('base64url'),
      });
      await owner.browser.post(`${base}/live/${ack.ok ? 'sold' : 'unsold'}`);
      if (ack.ok) bought += 1;
    }
    const path = `${base}/franchises/${team.id}/sheet`;
    const order = (await owner.browser.get(path)).json<TeamSheetView>().sheet.battingOrder;
    expect(order).toHaveLength(12);

    const bench = await owner.browser.request('PUT', path, {
      battingOrder: order,
      captainId: order[11],
    });
    expect(bench.statusCode).toBe(400);
    const playing = await owner.browser.request('PUT', path, {
      battingOrder: order,
      captainId: order[0],
      viceCaptainId: order[10],
    });
    expect(playing.statusCode, playing.body).toBe(200);

    // Once the auction is over, the owner locks the side in and it joins the line-ups
    expect((await owner.browser.post(`${base}/live/end`)).statusCode).toBe(200);
    const noCaptain = await owner.browser.request('PUT', path, {
      battingOrder: order,
      confirm: true,
    });
    expect(noCaptain.statusCode).toBe(400);
    const locked = await owner.browser.request('PUT', path, {
      battingOrder: order,
      captainId: order[0],
      confirm: true,
    });
    expect(locked.statusCode, locked.body).toBe(200);
    expect(locked.json<TeamSheetView>().sheet.confirmedAt).not.toBeNull();
    const lineups = (await owner.browser.get(`${base}/lineups`)).json<LineupsView>();
    const ours = lineups.teams.find((view) => view.sheet.franchiseId === team.id);
    expect(ours?.sheet.captainId).toBe(order[0]);
    expect(ours?.squad).toHaveLength(12);
  });
});
