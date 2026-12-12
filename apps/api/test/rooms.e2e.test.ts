import type { AuctionDetail, RoomPreview } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  Browser,
  signUp,
  startTestApp,
  type TestApp,
  tokenFrom,
  waitForEmail,
} from './support/app.js';

let t: TestApp;

beforeAll(async () => {
  t = await startTestApp();
});

afterAll(async () => {
  await t?.close();
});

async function room() {
  const host = await signUp(t);
  const created = await host.browser.post('/api/orgs', { name: 'Room Link League' });
  const orgId = created.json<{ organization: { id: string } }>().organization.id;
  const response = await host.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: 'Link night',
    presetId: 'sample-league',
  });
  expect(response.statusCode, response.body).toBe(201);
  const auction = response.json<{ auction: AuctionDetail }>().auction;
  return { host, orgId, auction };
}

const preview = async (code: string) =>
  (await new Browser(t.app).get(`/api/rooms/${code}`)).json<{ room: RoomPreview }>().room;

describe('room links', () => {
  it('shows a room to anyone with its code, and nothing without it', async () => {
    const { auction } = await room();
    expect(auction.joinCode).toMatch(/^[a-f0-9]{12}$/);

    const shown = await preview(auction.joinCode);
    expect(shown).toMatchObject({ auctionId: auction.id, name: 'Link night', open: true });
    expect(shown.teams).toHaveLength(auction.franchises.length);

    const wrong = await new Browser(t.app).get('/api/rooms/000000000000');
    expect(wrong.statusCode).toBe(404);
  });

  it('lets someone join under their own name and take an open team', async () => {
    const { orgId, auction } = await room();
    const [first, second] = auction.franchises;
    const player = await signUp(t);

    const joined = await player.browser.post(`/api/rooms/${auction.joinCode}/join`, {
      displayName: 'Riya',
      franchiseId: first!.id,
    });
    expect(joined.statusCode, joined.body).toBe(200);
    expect(joined.json()).toEqual({ orgId, auctionId: auction.id });
    expect((await preview(auction.joinCode)).teams.find((x) => x.id === first!.id)?.owner).toBe(
      'Riya',
    );

    // A second person cannot take a team that is already run
    const rival = await signUp(t);
    const taken = await rival.browser.post(`/api/rooms/${auction.joinCode}/join`, {
      displayName: 'Sam',
      franchiseId: first!.id,
    });
    expect(taken.statusCode).toBe(409);

    // Switching team gives up the first one
    const path = `/api/orgs/${orgId}/auctions/${auction.id}/franchises`;
    const moved = await player.browser.post(`${path}/${second!.id}/claim`);
    expect(moved.statusCode, moved.body).toBe(200);
    const owners = moved
      .json<{ auction: AuctionDetail }>()
      .auction.franchises.filter((team) => team.owner);
    expect(owners.map((team) => [team.id, team.owner?.displayName])).toEqual([
      [second!.id, 'Riya'],
    ]);

    const left = await player.browser.delete(`${path}/${second!.id}/claim`);
    expect(left.statusCode, left.body).toBe(200);
    expect(
      left.json<{ auction: AuctionDetail }>().auction.franchises.every((team) => !team.owner),
    ).toBe(true);
  });

  it('keeps teams for members who can bid for them', async () => {
    const { host, orgId, auction } = await room();
    const viewer = await signUp(t);
    await host.browser.post(`/api/orgs/${orgId}/invitations`, {
      email: viewer.email,
      role: 'viewer',
    });
    const token = tokenFrom(
      await waitForEmail(t.mailbox, viewer.email, (m) => m.subject.includes('invited')),
    );
    expect((await viewer.browser.post('/api/invitations/accept', { token })).statusCode).toBe(200);

    const claim = await viewer.browser.post(
      `/api/orgs/${orgId}/auctions/${auction.id}/franchises/${auction.franchises[0]!.id}/claim`,
    );
    expect(claim.statusCode).toBe(403);
    expect((await preview(auction.joinCode)).teams[0]!.owner).toBeNull();
  });

  it('fixes the teams once the host starts the bidding', async () => {
    const { host, orgId, auction } = await room();
    const player = await signUp(t);
    await player.browser.post(`/api/rooms/${auction.joinCode}/join`, {
      displayName: 'Riya',
      franchiseId: auction.franchises[0]!.id,
    });

    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    expect((await player.browser.post(`${base}/live/start`)).statusCode).toBe(403);
    await host.browser.post(`${base}/status`, { status: 'ready', expectedVersion: 1 });
    expect((await host.browser.post(`${base}/live/start`)).statusCode).toBe(200);

    const release = await player.browser.delete(
      `${base}/franchises/${auction.franchises[0]!.id}/claim`,
    );
    expect(release.statusCode).toBe(409);
    expect((await player.browser.post(`/api/orgs/${orgId}/leave`)).statusCode).toBe(409);
    expect((await preview(auction.joinCode)).open).toBe(false);
  });
});
