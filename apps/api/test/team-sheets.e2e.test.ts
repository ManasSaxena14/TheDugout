import { randomBytes } from 'node:crypto';
import type {
  AuctionDetail,
  LiveSnapshot,
  PlayerSummary,
  TeamSheetView,
} from '@leagueforge/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LiveService } from '../src/live/live.service.js';
import { signUp, startTestApp, type TestApp, tokenFrom, waitForEmail } from './support/app.js';

let t: TestApp;
let live: LiveService;

beforeAll(async () => {
  t = await startTestApp({ LIVE_OPEN_MS: '60000', LIVE_EXTEND_MS: '30000' });
  live = t.app.get(LiveService);
});

afterAll(async () => {
  await t?.close();
});

type Owner = Awaited<ReturnType<typeof signUp>>;
const requestId = () => randomBytes(9).toString('base64url');

// Sells the next `count` lots to one team at their base price
async function sellTo(
  owner: Owner,
  auction: AuctionDetail,
  base: string,
  teamId: string,
  count: number,
) {
  const sold: string[] = [];
  for (let i = 0; i < count; i++) {
    const lot = (await owner.browser.post(`${base}/live/next`)).json<{ snapshot: LiveSnapshot }>()
      .snapshot.lot!;
    const ack = await live.bid(owner.userId, {
      auctionId: auction.id,
      franchiseId: teamId,
      amount: lot.basePrice,
      requestId: requestId(),
    });
    expect(ack.ok).toBe(true);
    await owner.browser.post(`${base}/live/sold`);
    sold.push(lot.playerId);
  }
  return sold;
}

async function started(owner: Owner, body: Record<string, unknown>) {
  const org = await owner.browser.post('/api/orgs', { name: 'Sheet League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Sheets ${randomBytes(3).toString('hex')}`,
    ...body,
  });
  expect(created.statusCode, created.body).toBe(201);
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  return { orgId, auction, base: `/api/orgs/${orgId}/auctions/${auction.id}` };
}

async function begin(owner: Owner, base: string) {
  const fresh = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
  const ready = await owner.browser.post(`${base}/status`, {
    status: 'ready',
    expectedVersion: fresh.version,
  });
  expect(ready.statusCode, ready.body).toBe(200);
  expect((await owner.browser.post(`${base}/live/start`)).statusCode).toBe(200);
  return fresh;
}

describe('cricket team sheets', () => {
  it('starts in bought order, saves a new batting order, and refuses players from elsewhere', async () => {
    const owner = await signUp(t);
    const { auction, base } = await started(owner, { presetId: 'sample-league' });
    await begin(owner, base);
    const [a, b] = auction.franchises;
    const ours = await sellTo(owner, auction, base, a!.id, 3);
    const theirs = await sellTo(owner, auction, base, b!.id, 1);
    const sheetPath = `${base}/franchises/${a!.id}/sheet`;

    const first = (await owner.browser.get(sheetPath)).json<TeamSheetView>();
    expect(first.canEdit).toBe(true);
    expect(first.squad.map((p) => p.id)).toEqual(ours);
    expect(first.sheet.battingOrder).toEqual(ours);

    const reversed = [...ours].reverse();
    const saved = await owner.browser.request('PUT', sheetPath, { battingOrder: reversed });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<TeamSheetView>().sheet.battingOrder).toEqual(reversed);

    const foreign = await owner.browser.request('PUT', sheetPath, {
      battingOrder: [...ours, theirs[0]],
    });
    expect(foreign.statusCode).toBe(400);
    const twice = await owner.browser.request('PUT', sheetPath, {
      battingOrder: [ours[0], ours[0]],
    });
    expect(twice.statusCode).toBe(400);
  });

  it('appoints a captain and vice-captain from the squad only', async () => {
    const owner = await signUp(t);
    const { auction, base } = await started(owner, { presetId: 'sample-league' });
    await begin(owner, base);
    const [a, b] = auction.franchises;
    const ours = await sellTo(owner, auction, base, a!.id, 2);
    const theirs = await sellTo(owner, auction, base, b!.id, 1);
    const path = `${base}/franchises/${a!.id}/sheet`;
    expect((await owner.browser.get(path)).json<TeamSheetView>().sheet.captainId).toBeNull();

    const saved = await owner.browser.request('PUT', path, {
      captainId: ours[1],
      viceCaptainId: ours[0],
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<TeamSheetView>().sheet).toMatchObject({
      captainId: ours[1],
      viceCaptainId: ours[0],
    });

    const outsider = await owner.browser.request('PUT', path, { captainId: theirs[0] });
    expect(outsider.statusCode).toBe(400);
    const same = await owner.browser.request('PUT', path, {
      captainId: ours[0],
      viceCaptainId: ours[0],
    });
    expect(same.statusCode).toBe(400);
  });

  it('lets league members read a sheet but not change one that is not theirs', async () => {
    const owner = await signUp(t);
    const { orgId, auction, base } = await started(owner, { presetId: 'sample-league' });
    const viewer = await signUp(t);
    await owner.browser.post(`/api/orgs/${orgId}/invitations`, {
      email: viewer.email,
      role: 'viewer',
    });
    const token = tokenFrom(
      await waitForEmail(t.mailbox, viewer.email, (m) => m.subject.includes('invited')),
    );
    expect((await viewer.browser.post('/api/invitations/accept', { token })).statusCode).toBe(200);
    const path = `${base}/franchises/${auction.franchises[0]!.id}/sheet`;
    const read = await viewer.browser.get(path);
    expect(read.statusCode).toBe(200);
    expect(read.json<TeamSheetView>().canEdit).toBe(false);
    expect((await viewer.browser.request('PUT', path, { battingOrder: [] })).statusCode).toBe(403);
  });
});

describe('football team sheets', () => {
  it('places players in a formation and names a head coach the team bought', async () => {
    const owner = await signUp(t);
    const { auction, base } = await started(owner, { sport: 'football' });
    const fresh = (await owner.browser.get(base)).json<{ auction: AuctionDetail }>().auction;
    await owner.browser.patch(base, {
      expectedVersion: fresh.version,
      rules: { ...fresh.rules, squadMin: 1, squadMax: 5, overseasMax: 5 },
    });
    for (const [name, code] of [
      ['North FC', 'NFC'],
      ['South FC', 'SFC'],
    ]) {
      await owner.browser.post(`${base}/franchises`, {
        name,
        code,
        primaryColor: '#112233',
        secondaryColor: '#445566',
      });
    }
    for (const [name, role] of [
      ['Keeper One', 'goalkeeper'],
      ['Striker One', 'forward'],
      ['Coach One', 'coach'],
      ['Spare One', 'defender'],
    ]) {
      const added = await owner.browser.post(`${base}/players`, {
        name,
        role,
        country: 'Spain',
        capped: true,
        basePrice: 1_000_000,
      });
      expect(added.statusCode, added.body).toBe(201);
    }
    const ready = await begin(owner, base);
    const team = ready.franchises[0]!;
    // The room calls the positions in turn, so the coach comes up last of the four
    const ids = await sellTo(owner, auction, base, team.id, 4);
    const path = `${base}/franchises/${team.id}/sheet`;
    const squad = (await owner.browser.get(path)).json<TeamSheetView>().squad;
    const byRole = (role: PlayerSummary['role']) => squad.find((p) => p.role === role)!.id;
    expect(ids).toHaveLength(4);

    const good = await owner.browser.request('PUT', path, {
      formation: '4-3-3',
      slots: { gk: byRole('goalkeeper'), '2-1': byRole('forward') },
      headCoachId: byRole('coach'),
    });
    expect(good.statusCode, good.body).toBe(200);
    expect(good.json<TeamSheetView>().sheet).toMatchObject({
      formation: '4-3-3',
      headCoachId: byRole('coach'),
    });

    const coachOnPitch = await owner.browser.request('PUT', path, {
      formation: '4-3-3',
      slots: { gk: byRole('coach') },
    });
    expect(coachOnPitch.statusCode).toBe(400);
    const playerAsCoach = await owner.browser.request('PUT', path, {
      formation: '4-3-3',
      headCoachId: byRole('forward'),
    });
    expect(playerAsCoach.statusCode).toBe(400);
    const wrongSport = await owner.browser.request('PUT', path, { formation: 'K 4-1-2' });
    expect(wrongSport.statusCode).toBe(400);
    const noShape = await owner.browser.request('PUT', path, {
      slots: { gk: byRole('goalkeeper') },
    });
    expect(noShape.statusCode).toBe(400);
  });
});
