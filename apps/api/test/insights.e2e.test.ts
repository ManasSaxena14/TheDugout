import { randomBytes } from 'node:crypto';
import {
  type AuctionDetail,
  type AuctionReview,
  CRORE,
  defaultAuctionRules,
  type LiveSnapshot,
  type OwnerHint,
  type RoomAssist,
  type TidyResult,
} from '@leagueforge/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

// These run without a Groq key, so every answer is the plain one built from the same numbers
let t: TestApp;
let live: LiveService;

beforeAll(async () => {
  t = await startTestApp();
  live = t.app.get(LiveService);
});

afterAll(async () => {
  await t?.close();
});

async function league() {
  const host = await signUp(t);
  const org = await host.browser.post('/api/orgs', { name: 'Insight League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  return { host, orgId };
}

async function presetRoom() {
  const { host, orgId } = await league();
  const created = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Insight ${randomBytes(3).toString('hex')}`,
    presetId: 'sample-league',
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  return { host, orgId, auction, base: `/api/orgs/${orgId}/auctions/${auction.id}` };
}

describe('setting a room up from a sentence', () => {
  it('reads the description into settings the organiser can check', async () => {
    const { host } = await league();
    const res = await host.browser.post('/api/assist/room', {
      text: '8 teams, ₹100 Cr purse, 18 players each',
    });
    expect(res.statusCode, res.body).toBe(200);
    const assist = res.json<RoomAssist>();
    expect(assist.source).toBe('plain');
    expect(assist.plan).toMatchObject({ teamCount: 8, purse: 100 * CRORE, squadMax: 18 });
    expect(assist.understood).toContain('8 teams');
  });

  it('creates a scratch room with the rules and teams it was given', async () => {
    const { host, orgId } = await league();
    const res = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
      name: `Scratch ${randomBytes(3).toString('hex')}`,
      rules: { ...defaultAuctionRules, purse: 80 * CRORE, squadMin: 12, squadMax: 16 },
      teams: ['Red', 'Blue', 'Green'].map((name, i) => ({
        name: `${name} Hawks`,
        code: `${name.slice(0, 2).toUpperCase()}H${i}`,
        primaryColor: '#aa2233',
        secondaryColor: '#ffffff',
      })),
    });
    expect(res.statusCode, res.body).toBe(201);
    const { auction } = res.json<{ auction: AuctionDetail }>();
    expect(auction.rules).toMatchObject({ purse: 80 * CRORE, squadMin: 12, squadMax: 16 });
    expect(auction.franchises.map((team) => team.name).sort()).toEqual([
      'Blue Hawks',
      'Green Hawks',
      'Red Hawks',
    ]);
  });
});

describe('the review of an auction', () => {
  it('waits for the end, then grades every team that bought someone', async () => {
    const { host, auction, base } = await presetRoom();
    expect((await host.browser.get(`${base}/review`)).statusCode).toBe(409);

    await host.browser.post(`${base}/status`, {
      status: 'ready',
      expectedVersion: auction.version,
    });
    await host.browser.post(`${base}/live/start`);
    const buyers = auction.franchises.slice(0, 2);
    for (const team of buyers) {
      const { snapshot } = (await host.browser.post(`${base}/live/next`)).json<{
        snapshot: LiveSnapshot;
      }>();
      const ack = await live.bid(host.userId, {
        auctionId: auction.id,
        franchiseId: team.id,
        amount: snapshot.lot!.price,
        requestId: randomBytes(9).toString('base64url'),
      });
      expect(ack.ok).toBe(true);
      expect((await host.browser.post(`${base}/live/sold`)).statusCode).toBe(200);
    }
    expect((await host.browser.post(`${base}/live/end`)).statusCode).toBe(200);

    const res = await host.browser.get(`${base}/review`);
    expect(res.statusCode, res.body).toBe(200);
    const { review } = res.json<{ review: AuctionReview }>();
    expect(review.source).toBe('plain');
    expect(review.teams.map((team) => team.franchiseId).sort()).toEqual(
      buyers.map((team) => team.id).sort(),
    );
    for (const team of review.teams) {
      expect(team.grade).toMatch(/^(A\+|A|B\+|B|C\+|C|D)$/);
      expect(team.verdict).toContain(team.grade);
      expect(team.side.length).toBeGreaterThan(0);
    }
    expect(review.story.body[0]).toMatch(/2 players sold/);
  });
});

describe("an owner's private note", () => {
  it('is for the owner of the team alone', async () => {
    const { host, auction, base } = await presetRoom();
    const team = auction.franchises[0]!;
    const owner = await signUp(t);
    await owner.browser.post(`/api/rooms/${auction.joinCode}/join`, {
      displayName: 'Riya',
      franchiseId: team.id,
    });

    const mine = await owner.browser.get(`${base}/franchises/${team.id}/hint`);
    expect(mine.statusCode, mine.body).toBe(200);
    const { hint } = mine.json<{ hint: OwnerHint }>();
    expect(hint.source).toBe('plain');
    expect(hint.text).toMatch(/You have .+ for \d+ places/);

    expect((await host.browser.get(`${base}/franchises/${team.id}/hint`)).statusCode).toBe(403);
  });
});

describe('tidying a player sheet', () => {
  it('leaves the sheet alone and lists what it could not read when Groq is off', async () => {
    const { host, base } = await presetRoom();
    const res = await host.browser.post(`${base}/players/import/tidy`, {
      csv: 'Player Name,Type,Nation,Reserve\nAna Lee,WK-Bat,India,Rs 1.5 crore\n',
    });
    expect(res.statusCode, res.body).toBe(200);
    const result = res.json<TidyResult>();
    expect(result.changes).toEqual([]);
    expect(result.unmatched).toContain('Column "Player Name"');
  });

  it('has nothing to do for a sheet the import already reads', async () => {
    const { host, base } = await presetRoom();
    const csv = 'Name,Role,Country,Base Price\nAna Lee,Batter,India,20 L\n';
    const res = await host.browser.post(`${base}/players/import/tidy`, { csv });
    expect(res.json<TidyResult>()).toEqual({ csv, changes: [], unmatched: [], source: 'plain' });
  });
});
