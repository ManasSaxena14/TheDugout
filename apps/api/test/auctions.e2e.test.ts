import type { AuctionDetail, ImportResult, PlayerPage } from '@leagueforge/shared';
import { CRORE, defaultAuctionRules, LAKH } from '@leagueforge/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser } from './support/app.js';
import { signUp, startTestApp, type TestApp, tokenFrom, waitForEmail } from './support/app.js';

let t: TestApp;

beforeAll(async () => {
  t = await startTestApp();
});

afterAll(async () => {
  await t?.close();
});

async function league(name = 'Auction Test League') {
  const owner = await signUp(t);
  const created = await owner.browser.post('/api/orgs', { name });
  expect(created.statusCode).toBe(201);
  const orgId = created.json<{ organization: { id: string } }>().organization.id;
  return { ...owner, orgId };
}

async function addMember(owner: Browser, orgId: string, role: string) {
  const member = await signUp(t);
  await owner.post(`/api/orgs/${orgId}/invitations`, { email: member.email, role });
  const token = tokenFrom(
    await waitForEmail(t.mailbox, member.email, (m) => m.subject.includes('invited')),
  );
  expect((await member.browser.post('/api/invitations/accept', { token })).statusCode).toBe(200);
  return member;
}

async function createAuction(browser: Browser, orgId: string, body: Record<string, unknown>) {
  const response = await browser.post(`/api/orgs/${orgId}/auctions`, body);
  expect(response.statusCode, response.body).toBe(201);
  return response.json<{ auction: AuctionDetail }>().auction;
}

// Reads the ledger as the database sees it, inside the organisation's tenant context
async function ledger(orgId: string, auctionId: string) {
  const client = await t.db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.org_id', $1, true)`, [orgId]);
    const { rows } = await client.query<{ txn_id: string; account: string; amount: string }>(
      'SELECT txn_id, account, amount FROM purse_ledger WHERE auction_id = $1',
      [auctionId],
    );
    await client.query('COMMIT');
    return rows.map((row) => ({ ...row, amount: Number(row.amount) }));
  } finally {
    client.release();
  }
}

const csv = (lines: string[]) => ['Name,Role,Country,Capped,Base Price,Set', ...lines].join('\n');

describe('auction setup', () => {
  it('creates a blank auction with the default rules', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Winter Auction' });

    expect(auction).toMatchObject({
      status: 'draft',
      version: 1,
      rules: defaultAuctionRules,
      franchises: [],
      pool: { total: 0 },
    });
    const list = (await browser.get(`/api/orgs/${orgId}/auctions`)).json<{
      auctions: { id: string }[];
    }>();
    expect(list.auctions.map((a) => a.id)).toEqual([auction.id]);

    const duplicate = await browser.post(`/api/orgs/${orgId}/auctions`, { name: 'Winter Auction' });
    expect(duplicate.statusCode).toBe(409);
  });

  it('builds a full auction from a preset with a balanced, funded ledger', async () => {
    const { browser, orgId } = await league();
    const presets = (await browser.get(`/api/orgs/${orgId}/auction-presets`)).json<{
      presets: { id: string; franchiseCount: number; playerCount: number }[];
    }>().presets;
    // The sample league is a fallback: listed only when no other preset is installed
    const sample = presets.find((preset) => preset.id === 'sample-league');
    if (sample) expect(sample).toMatchObject({ franchiseCount: 8, playerCount: 168 });
    else expect(presets.length).toBeGreaterThan(0);

    const auction = await createAuction(browser, orgId, {
      name: 'Sample',
      presetId: 'sample-league',
    });
    expect(auction.franchises).toHaveLength(8);
    expect(auction.pool.total).toBe(168);
    expect(auction.pool.byStatus.available).toBe(168);
    for (const team of auction.franchises) expect(team.purseRemaining).toBe(auction.rules.purse);

    // The list view counts teams and players with its own query, so check it separately
    const listed = (await browser.get(`/api/orgs/${orgId}/auctions`)).json<{
      auctions: { id: string; franchiseCount: number; playerCount: number }[];
    }>();
    expect(listed.auctions.find((a) => a.id === auction.id)).toMatchObject({
      franchiseCount: 8,
      playerCount: 168,
    });

    const legs = await ledger(orgId, auction.id);
    expect(legs).toHaveLength(16);
    expect(legs.reduce((sum, leg) => sum + leg.amount, 0)).toBe(0);

    const missing = await browser.post(`/api/orgs/${orgId}/auctions`, {
      name: 'Nope',
      presetId: 'no-such-preset',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('serves the preset catalogue to anyone, featured presets first', async () => {
    const { browser } = await signUp(t);
    const response = await browser.get('/api/auction-presets');
    expect(response.statusCode).toBe(200);
    const { presets, upcoming } = response.json<{
      presets: {
        id: string;
        featured?: { sport: string; accent: string };
        crests: { code: string }[];
      }[];
      upcoming: { id: string }[];
    }>();
    const first = presets[0];
    expect(first?.featured).toMatchObject({ sport: 'Cricket' });
    expect(first?.crests.length).toBeGreaterThan(0);
    // Anything featured is listed ahead of anything that is not, in the order the presets ask for
    const flags = presets.map((preset) => Boolean(preset.featured));
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
    expect(Array.isArray(upcoming)).toBe(true);

    const anonymous = await new (browser.constructor as typeof Browser)(t.app).get(
      '/api/auction-presets',
    );
    // Public, for the landing page; creating from it still needs a session
    expect(anonymous.statusCode).toBe(200);
  });

  it('rejects a write based on a stale version', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Versioned' });
    const url = `/api/orgs/${orgId}/auctions/${auction.id}`;

    const first = await browser.patch(url, { expectedVersion: 1, name: 'First edit' });
    expect(first.statusCode).toBe(200);
    expect(first.json<{ auction: AuctionDetail }>().auction.version).toBe(2);

    const stale = await browser.patch(url, { expectedVersion: 1, name: 'Second edit' });
    expect(stale.statusCode).toBe(409);
    expect((await browser.get(url)).json<{ auction: AuctionDetail }>().auction.name).toBe(
      'First edit',
    );
  });

  it('applies a purse change to every team as balanced adjustments', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, {
      name: 'Purse',
      presetId: 'sample-league',
    });
    const rules = { ...auction.rules, purse: auction.rules.purse + 20 * CRORE };

    const updated = await browser.patch(`/api/orgs/${orgId}/auctions/${auction.id}`, {
      expectedVersion: auction.version,
      rules,
    });
    expect(updated.statusCode, updated.body).toBe(200);
    for (const team of updated.json<{ auction: AuctionDetail }>().auction.franchises) {
      expect(team.purseRemaining).toBe(rules.purse);
    }
    const legs = await ledger(orgId, auction.id);
    expect(legs).toHaveLength(32);
    expect(legs.reduce((sum, leg) => sum + leg.amount, 0)).toBe(0);
    const byTxn = new Map<string, number>();
    for (const leg of legs) byTxn.set(leg.txn_id, (byTxn.get(leg.txn_id) ?? 0) + leg.amount);
    expect([...byTxn.values()].every((sum) => sum === 0)).toBe(true);

    const invalid = await browser.patch(`/api/orgs/${orgId}/auctions/${auction.id}`, {
      expectedVersion: auction.version + 1,
      rules: { ...rules, squadMin: 30, squadMax: 20 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(
      invalid.json<{ error: { fields: Record<string, string> } }>().error.fields,
    ).toHaveProperty('rules.squadMax');
  });

  it('imports players idempotently and reports bad rows', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Import' });
    const url = `/api/orgs/${orgId}/auctions/${auction.id}/players/import`;
    const file = csv([
      'Asha Rao,WK,India,yes,2 Cr,Marquee',
      'Liam Hart,AR,England,yes,75 L,All-rounders',
      'Kiran Das,BOWL,India,no,30 L,Uncapped',
      'Broken,Juggler,India,no,30 L,',
    ]);

    const first = (await browser.post(url, { csv: file })).json<ImportResult>();
    expect(first).toEqual({
      created: 3,
      updated: 0,
      unchanged: 0,
      errors: [{ row: 5, message: 'Unknown role "Juggler"' }],
    });

    const again = (await browser.post(url, { csv: file })).json<ImportResult>();
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 3 });

    const edited = file.replace('Liam Hart,AR,England,yes,75 L', 'Liam Hart,AR,England,yes,1 Cr');
    const third = (
      await browser.post(url, { csv: `${edited}\nNew Face,BAT,India,no,30 L,` })
    ).json<ImportResult>();
    expect(third).toMatchObject({ created: 1, updated: 1, unchanged: 2 });

    const page = (
      await browser.get(`/api/orgs/${orgId}/auctions/${auction.id}/players`)
    ).json<PlayerPage>();
    expect(page.players.map((p) => [p.lot, p.name])).toEqual([
      [1, 'Asha Rao'],
      [2, 'Liam Hart'],
      [3, 'Kiran Das'],
      [4, 'New Face'],
    ]);
    expect(page.players[1]).toMatchObject({ overseas: true, basePrice: 1 * CRORE });
  });

  it('stores a photo per player and updates it on re-import', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Photos' });
    const url = `/api/orgs/${orgId}/auctions/${auction.id}/players/import`;
    const header = 'Name,Role,Country,Capped,Base Price,Image';
    await browser.post(url, {
      csv: `${header}\nAsha Rao,WK,India,yes,2 Cr,https://img.example.test/asha.png\nKiran Das,BOWL,India,no,30 L,`,
    });
    const second = await browser.post(url, {
      csv: `${header}\nAsha Rao,WK,India,yes,2 Cr,https://img.example.test/asha-new.png\nKiran Das,BOWL,India,no,30 L,`,
    });
    expect(second.json<ImportResult>()).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
    const page = (
      await browser.get(`/api/orgs/${orgId}/auctions/${auction.id}/players`)
    ).json<PlayerPage>();
    expect(page.players.map((p) => p.imageUrl)).toEqual([
      'https://img.example.test/asha-new.png',
      null,
    ]);
  });

  it('keeps a rating and bowling style on a player, and refuses impossible ones', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Ratings' });
    const url = `/api/orgs/${orgId}/auctions/${auction.id}/players`;
    const player = {
      name: 'Asha Rao',
      role: 'bowler',
      country: 'India',
      capped: true,
      basePrice: 50 * LAKH,
    };

    const added = await browser.post(url, { ...player, rating: 88, style: 'spin' });
    expect(added.statusCode, added.body).toBe(201);
    const page = (await browser.get(url)).json<PlayerPage>();
    expect(page.players[0]).toMatchObject({ rating: 88, style: 'spin', stats: null });

    expect((await browser.post(url, { ...player, name: 'Too High', rating: 101 })).statusCode).toBe(
      400,
    );
    expect(
      (await browser.post(url, { ...player, name: 'Odd Style', style: 'googly' })).statusCode,
    ).toBe(400);
    const plain = await browser.post(url, { ...player, name: 'Plain Player' });
    expect(plain.json<{ player: { rating: number } }>().player.rating).toBeGreaterThanOrEqual(40);
  });

  it('keeps lots unique when imports race', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Race' });
    const url = `/api/orgs/${orgId}/auctions/${auction.id}/players/import`;
    const files = [0, 1, 2].map((n) =>
      csv(Array.from({ length: 20 }, (_, i) => `Player ${n}-${i},BAT,India,no,30 L,`)),
    );

    const results = await Promise.all(files.map((file) => browser.post(url, { csv: file })));
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);

    const page = (
      await browser.get(`/api/orgs/${orgId}/auctions/${auction.id}/players?limit=100`)
    ).json<PlayerPage>();
    expect(page.players.map((p) => p.lot)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  });

  it('pages through the pool with a stable cursor and filters', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, {
      name: 'Pages',
      presetId: 'sample-league',
    });
    const base = `/api/orgs/${orgId}/auctions/${auction.id}/players`;

    const seen: number[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `?limit=50&cursor=${cursor}` : '?limit=50';
      const page: PlayerPage = (await browser.get(`${base}${query}`)).json<PlayerPage>();
      seen.push(...page.players.map((p) => p.lot));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 168 }, (_, i) => i + 1));

    const keepers = (await browser.get(`${base}?role=wicket_keeper&limit=100`)).json<PlayerPage>();
    expect(keepers.players.length).toBe(auction.pool.byRole.wicket_keeper);
    expect(keepers.players.every((p) => p.role === 'wicket_keeper')).toBe(true);

    expect((await browser.get(`${base}?cursor=not-a-cursor`)).statusCode).toBe(400);
  });

  it('lets every member read but only managers change anything', async () => {
    const { browser: owner, orgId } = await league();
    const auction = await createAuction(owner, orgId, { name: 'Roles' });
    const viewer = await addMember(owner, orgId, 'viewer');
    const outsider = await signUp(t);
    const url = `/api/orgs/${orgId}/auctions/${auction.id}`;

    expect((await viewer.browser.get(url)).statusCode).toBe(200);
    expect((await viewer.browser.get(`${url}/players`)).statusCode).toBe(200);
    expect(
      (await viewer.browser.patch(url, { expectedVersion: 1, name: 'Mine now' })).statusCode,
    ).toBe(403);
    expect(
      (await viewer.browser.post(`/api/orgs/${orgId}/auctions`, { name: 'Viewer auction' }))
        .statusCode,
    ).toBe(403);
    expect((await outsider.browser.get(url)).statusCode).toBe(404);
  });

  it('only marks a complete auction ready, then locks its setup', async () => {
    const { browser, orgId } = await league();
    const empty = await createAuction(browser, orgId, { name: 'Empty' });
    const notReady = await browser.post(`/api/orgs/${orgId}/auctions/${empty.id}/status`, {
      status: 'ready',
      expectedVersion: 1,
    });
    expect(notReady.statusCode).toBe(409);

    const auction = await createAuction(browser, orgId, {
      name: 'Complete',
      presetId: 'sample-league',
    });
    const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
    const ready = await browser.post(`${base}/status`, { status: 'ready', expectedVersion: 1 });
    expect(ready.statusCode, ready.body).toBe(200);
    expect(ready.json<{ auction: AuctionDetail }>().auction).toMatchObject({
      status: 'ready',
      version: 2,
    });

    const locked = await browser.post(`${base}/players`, {
      name: 'Late Entry',
      role: 'batter',
      country: 'India',
      capped: false,
      basePrice: 30 * LAKH,
    });
    expect(locked.statusCode).toBe(409);

    const reopened = await browser.post(`${base}/status`, { status: 'draft', expectedVersion: 2 });
    expect(reopened.statusCode).toBe(200);
  });

  it('assigns teams only to team owners, one team each', async () => {
    const { browser: owner, orgId } = await league();
    const auction = await createAuction(owner, orgId, {
      name: 'Owners',
      presetId: 'sample-league',
    });
    const teamOwner = await addMember(owner, orgId, 'team_owner');
    const viewer = await addMember(owner, orgId, 'viewer');
    const [first, second] = auction.franchises;
    const url = (id: string) => `/api/orgs/${orgId}/auctions/${auction.id}/franchises/${id}`;

    expect((await owner.patch(url(first!.id), { ownerUserId: viewer.userId })).statusCode).toBe(
      400,
    );
    const assigned = await owner.patch(url(first!.id), { ownerUserId: teamOwner.userId });
    expect(assigned.statusCode).toBe(200);
    expect(
      assigned.json<{ auction: AuctionDetail }>().auction.franchises.find((f) => f.id === first!.id)
        ?.owner,
    ).toEqual({ userId: teamOwner.userId, displayName: 'Test Player' });

    expect((await owner.patch(url(second!.id), { ownerUserId: teamOwner.userId })).statusCode).toBe(
      409,
    );
  });

  it('refuses unbalanced or rewritten ledger entries at the database', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, {
      name: 'Ledger',
      presetId: 'sample-league',
    });
    const franchiseId = auction.franchises[0]!.id;
    const client = await t.db.connect();
    const inTenant = async (sql: string, params: unknown[]) => {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.org_id', $1, true)`, [orgId]);
      try {
        const result = await client.query(sql, params);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    };
    try {
      await expect(
        inTenant(
          `INSERT INTO purse_ledger (txn_id, organization_id, auction_id, franchise_id, account, kind, amount)
           VALUES (gen_random_uuid(), $1, $2, $3, 'purse', 'adjustment', 500)`,
          [orgId, auction.id, franchiseId],
        ),
      ).rejects.toThrow(/does not balance/);

      const updated = await inTenant(`UPDATE purse_ledger SET amount = 1 WHERE auction_id = $1`, [
        auction.id,
      ]);
      const deleted = await inTenant(`DELETE FROM purse_ledger WHERE auction_id = $1`, [
        auction.id,
      ]);
      expect([updated.rowCount, deleted.rowCount]).toEqual([0, 0]);
    } finally {
      client.release();
    }
  });

  it('serves a fresh overview right after each write despite the cache', async () => {
    const { browser, orgId } = await league();
    const auction = await createAuction(browser, orgId, { name: 'Cached' });
    const url = `/api/orgs/${orgId}/auctions/${auction.id}`;
    await browser.get(url);

    await browser.post(`${url}/franchises`, {
      name: 'Goa Gulls',
      code: 'GOA',
      primaryColor: '#00AA88',
      secondaryColor: '#112233',
    });
    const after = (await browser.get(url)).json<{ auction: AuctionDetail }>().auction;
    expect(after.franchises.map((f) => [f.code, f.primaryColor, f.purseRemaining])).toEqual([
      ['GOA', '#00aa88', after.rules.purse],
    ]);

    const deleted = await browser.delete(url);
    expect(deleted.statusCode).toBe(204);
    expect((await browser.get(url)).statusCode).toBe(404);
  });
});
