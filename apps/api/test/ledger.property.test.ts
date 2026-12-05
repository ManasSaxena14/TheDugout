import type { AuctionDetail } from '@leagueforge/shared';
import { LAKH } from '@leagueforge/shared';
import { sql } from 'drizzle-orm';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  heldBalances,
  holdPurse,
  movePurse,
  purseBalances,
  releasePurse,
  settleHeld,
} from '../src/auctions/ledger.js';
import { DatabaseService } from '../src/database/database.service.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let database: DatabaseService;

beforeAll(async () => {
  t = await startTestApp();
  database = t.app.get(DatabaseService);
});

afterAll(async () => {
  await t?.close();
});

async function freshAuction(teamCount: number) {
  const owner = await signUp(t);
  const org = await owner.browser.post('/api/orgs', { name: 'Ledger Property League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const created = await owner.browser.post(`/api/orgs/${orgId}/auctions`, {
    name: `Ledger ${Math.random().toString(36).slice(2, 8)}`,
  });
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  for (let i = 0; i < teamCount; i++) {
    await owner.browser.post(`/api/orgs/${orgId}/auctions/${auction.id}/franchises`, {
      name: `Team ${i}`,
      code: `T${i}`,
      primaryColor: '#112233',
      secondaryColor: '#445566',
    });
  }
  const detail = (await owner.browser.get(`/api/orgs/${orgId}/auctions/${auction.id}`)).json<{
    auction: AuctionDetail;
  }>().auction;
  return { orgId, auction: detail, teams: detail.franchises.map((team) => team.id) };
}

const operation = fc.record({
  kind: fc.constantFrom('hold', 'release', 'settle', 'adjust-up'),
  team: fc.integer({ min: 0, max: 2 }),
  lakhs: fc.integer({ min: 1, max: 4000 }),
});

describe('purse ledger properties', () => {
  it('always balances, never overdraws, and matches a simple model', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(operation, { minLength: 1, maxLength: 25 }), async (operations) => {
        const { orgId, auction, teams } = await freshAuction(3);
        const initial = auction.rules.purse;
        const model = teams.map(() => ({ purse: initial, held: 0, spent: 0 }));

        for (const op of operations) {
          const scope = {
            organizationId: orgId,
            auctionId: auction.id,
            franchiseId: teams[op.team]!,
          };
          const amount = op.lakhs * LAKH;
          const state = model[op.team]!;
          const valid =
            op.kind === 'hold'
              ? state.purse >= amount
              : op.kind === 'release' || op.kind === 'settle'
                ? state.held >= amount
                : true;

          const attempt = database.withTenant({ orgId }, async (tx) => {
            if (op.kind === 'hold') await holdPurse(tx, scope, amount);
            else if (op.kind === 'release') await releasePurse(tx, scope, amount);
            else if (op.kind === 'settle') await settleHeld(tx, scope, amount);
            else await movePurse(tx, { ...scope, kind: 'adjustment', amount });
          });

          if (valid) {
            await attempt;
            if (op.kind === 'hold') {
              state.purse -= amount;
              state.held += amount;
            } else if (op.kind === 'release') {
              state.held -= amount;
              state.purse += amount;
            } else if (op.kind === 'settle') {
              state.held -= amount;
              state.spent += amount;
            } else {
              state.purse += amount;
            }
          } else {
            // The database itself refuses to overdraw, so a rule cannot be bypassed by a bug
            await expect(attempt).rejects.toThrow();
          }
        }

        const [purse, held, legs] = await database.withTenant({ orgId }, async (tx) => [
          await purseBalances(tx, teams),
          await heldBalances(tx, teams),
          await tx.execute<{ total: string; unbalanced: string }>(sql`
            SELECT coalesce(sum(amount), 0)::text AS total,
                   (SELECT count(*) FROM (
                      SELECT txn_id FROM purse_ledger WHERE auction_id = ${auction.id}
                      GROUP BY txn_id HAVING sum(amount) <> 0) u)::text AS unbalanced
            FROM purse_ledger WHERE auction_id = ${auction.id}`),
        ]);

        teams.forEach((id, i) => {
          expect(purse.get(id) ?? 0).toBe(model[i]!.purse);
          expect(held.get(id) ?? 0).toBe(model[i]!.held);
          expect(model[i]!.purse).toBeGreaterThanOrEqual(0);
        });
        expect(legs.rows[0]).toEqual({ total: '0', unbalanced: '0' });
      }),
      { numRuns: 12 },
    );
  }, 120_000);

  it('refuses a ledger write that would overdraw even when it balances', async () => {
    const { orgId, auction, teams } = await freshAuction(2);
    const scope = { organizationId: orgId, auctionId: auction.id, franchiseId: teams[0]! };
    await expect(
      database.withTenant({ orgId }, (tx) =>
        movePurse(tx, { ...scope, kind: 'settlement', amount: -(auction.rules.purse + LAKH) }),
      ),
    ).rejects.toThrow();
    const purse = await database.withTenant({ orgId }, (tx) => purseBalances(tx, teams));
    expect(purse.get(teams[0]!)).toBe(auction.rules.purse);
  });
});
