import { randomBytes } from 'node:crypto';
import { type AuctionDetail, CRORE, LAKH, type LiveSnapshot, nextBid } from '@leagueforge/shared';
import { sql } from 'drizzle-orm';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purseBalances } from '../src/auctions/ledger.js';
import { DatabaseService } from '../src/database/database.service.js';
import { LiveService } from '../src/live/live.service.js';
import { signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;
let live: LiveService;
let database: DatabaseService;

beforeAll(async () => {
  // Long clocks, so only the generated commands ever close a lot
  t = await startTestApp({ LIVE_OPEN_MS: '120000', LIVE_EXTEND_MS: '120000' });
  live = t.app.get(LiveService);
  database = t.app.get(DatabaseService);
});

afterAll(async () => {
  await t?.close();
});

const requestId = () => randomBytes(9).toString('base64url');

// Three teams with small purses and tight squad and overseas limits, so rules are hit constantly
async function tightAuction() {
  const owner = await signUp(t);
  const org = await owner.browser.post('/api/orgs', { name: 'Rules Property League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  const base = `/api/orgs/${orgId}/auctions`;
  const created = await owner.browser.post(base, {
    name: `Rules ${randomBytes(3).toString('hex')}`,
  });
  const auction = created.json<{ auction: AuctionDetail }>().auction;
  for (const code of ['AAA', 'BBB', 'CCC']) {
    await owner.browser.post(`${base}/${auction.id}/franchises`, {
      name: `Team ${code}`,
      code,
      primaryColor: '#112233',
      secondaryColor: '#445566',
    });
  }
  const rows = Array.from({ length: 24 }, (_, i) => {
    const country = i % 3 === 0 ? 'Australia' : 'India';
    const price = ['30 L', '50 L', '1 Cr', '1.5 Cr'][i % 4];
    return `Player ${i},${['BAT', 'BOWL', 'AR', 'WK'][i % 4]},${country},yes,${price}`;
  });
  await owner.browser.post(`${base}/${auction.id}/players/import`, {
    csv: ['Name,Role,Country,Capped,Base Price', ...rows].join('\n'),
  });
  const rules = {
    ...auction.rules,
    purse: 4 * CRORE,
    squadMin: 1,
    squadMax: 3,
    overseasMax: 1,
  };
  const updated = await owner.browser.patch(`${base}/${auction.id}`, { expectedVersion: 1, rules });
  const detail = updated.json<{ auction: AuctionDetail }>().auction;
  await owner.browser.post(`${base}/${auction.id}/status`, {
    status: 'ready',
    expectedVersion: detail.version,
  });
  const actor = { userId: owner.userId, orgId, role: 'owner' as const };
  await live.start(actor, auction.id);
  return { actor, auction: detail, orgId, teams: detail.franchises.map((team) => team.id) };
}

const command = fc.oneof(
  { weight: 3, arbitrary: fc.constant({ type: 'next' as const }) },
  {
    weight: 12,
    arbitrary: fc.record({
      type: fc.constant('bid' as const),
      team: fc.integer({ min: 0, max: 2 }),
      // Mostly the right amount, sometimes a wrong one
      skew: fc.constantFrom(0, 0, 0, 0, 1, -1, 5, 40),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ type: 'sold' as const }) },
  { weight: 1, arbitrary: fc.constant({ type: 'unsold' as const }) },
);

describe('live auction rule properties', () => {
  it('never lets a purse, squad or overseas limit be exceeded, and keeps the books exact', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(command, { minLength: 5, maxLength: 60 }), async (commands) => {
        const { actor, auction, orgId, teams } = await tightAuction();
        const accepted: number[] = [];

        for (const step of commands) {
          const snapshot = await live.snapshot(orgId, auction.id);
          const lot = snapshot?.lot;
          try {
            if (step.type === 'next') await live.nextLot(actor, auction.id);
            else if (step.type === 'sold') await live.closeNow(actor, auction.id, false);
            else if (step.type === 'unsold') await live.closeNow(actor, auction.id, true);
            else if (lot) {
              const correct = lot.leaderId
                ? nextBid(lot.price, auction.rules.increments)
                : lot.price;
              const amount = Math.max(LAKH, correct + step.skew * LAKH);
              const ack = await live.bid(actor.userId, {
                auctionId: auction.id,
                franchiseId: teams[step.team]!,
                amount,
                requestId: requestId(),
              });
              if (ack.ok) {
                // Only the exact next amount may ever be accepted
                expect(amount).toBe(correct);
                accepted.push(ack.price);
              }
            }
          } catch (error) {
            // Commands that make no sense right now (no lot open, nothing left) are refused cleanly
            expect((error as { code?: string }).code).toBe('conflict');
          }
        }

        const final = (await live.snapshot(orgId, auction.id)) as LiveSnapshot;
        const ledger = await database.withTenant({ orgId }, (tx) => purseBalances(tx, teams));
        const sold = await database.withTenant({ orgId }, (tx) =>
          tx.execute<{ franchise_id: string; n: string; spent: string; os: string }>(sql`
            SELECT franchise_id, count(*) AS n, sum(sold_price) AS spent,
                   count(*) FILTER (WHERE overseas) AS os
            FROM players WHERE auction_id = ${auction.id} AND status = 'sold'
            GROUP BY franchise_id`),
        );
        const bySquad = new Map(sold.rows.map((row) => [row.franchise_id, row]));

        for (const id of teams) {
          const team = final.teams[id]!;
          const row = bySquad.get(id);
          expect(team.purse).toBeGreaterThanOrEqual(0);
          expect(team.squad).toBeLessThanOrEqual(auction.rules.squadMax);
          expect(team.overseas).toBeLessThanOrEqual(auction.rules.overseasMax);
          // Redis, the database and the ledger agree, to the rupee
          expect(team.squad).toBe(Number(row?.n ?? 0));
          expect(team.overseas).toBe(Number(row?.os ?? 0));
          expect(team.purse).toBe(auction.rules.purse - Number(row?.spent ?? 0));
          expect(ledger.get(id)).toBe(team.purse);
        }
      }),
      { numRuns: 10 },
    );
  }, 180_000);

  it('answers the same request ID identically however often it is replayed', async () => {
    const { actor, auction, teams, orgId } = await tightAuction();
    await live.nextLot(actor, auction.id);
    const lot = (await live.snapshot(orgId, auction.id))!.lot!;
    const id = requestId();
    const replies = await Promise.all(
      Array.from({ length: 20 }, () =>
        live.bid(actor.userId, {
          auctionId: auction.id,
          franchiseId: teams[0]!,
          amount: lot.price,
          requestId: id,
        }),
      ),
    );
    expect(new Set(replies.map((reply) => JSON.stringify(reply))).size).toBe(1);
    expect(replies[0]!.ok).toBe(true);
    const after = (await live.snapshot(orgId, auction.id))!;
    expect(after.seq).toBe((replies[0] as { seq: number }).seq);
  });
});
