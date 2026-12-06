import { randomUUID } from 'node:crypto';
import type { UsageReport } from '@thedugout/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lastTwelveMonths } from '../src/usage/usage.service.js';
import { Browser, signUp, startTestApp, type TestApp } from './support/app.js';

let t: TestApp;

beforeAll(async () => {
  t = await startTestApp();
});

afterAll(async () => {
  await t?.close();
});

const report = async () =>
  (await new Browser(t.app).get('/api/usage')).json<{ usage: UsageReport }>().usage;

// A league with activity in the given months, counted from this month: 0 is now, 2 is two ago
async function leagueActiveIn(monthsAgo: number[]) {
  const host = await signUp(t);
  const org = await host.browser.post('/api/orgs', { name: 'Usage League' });
  const orgId = org.json<{ organization: { id: string } }>().organization.id;
  for (const ago of monthsAgo) {
    await t.db.query(
      `INSERT INTO usage_events (kind, subject_id, organization_id, month)
       VALUES ('auction_run', $1, $2, (date_trunc('month', now()) - make_interval(months => $3))::date)`,
      [randomUUID(), orgId, ago],
    );
  }
}

describe('usage', () => {
  it('counts auctions by month and the leagues that come back, for anyone to read', async () => {
    const before = await report();
    await leagueActiveIn([0]);
    await leagueActiveIn([2, 0]);
    const after = await report();

    expect(after.months).toHaveLength(12);
    expect(after.months.map((m) => m.month)).toEqual(lastTwelveMonths(new Date()));
    const now = (r: UsageReport) => r.months.at(-1)!;
    expect(now(after).auctionsRun - now(before).auctionsRun).toBe(2);
    expect(now(after).leaguesActive - now(before).leaguesActive).toBe(2);
    expect(now(after).leaguesReturning - now(before).leaguesReturning).toBe(1);
    expect(after.totals.leagues - before.totals.leagues).toBe(2);
    expect(after.totals.leaguesReturned - before.totals.leaguesReturned).toBe(1);
    expect(after.since).not.toBeNull();
  });

  it('lists the twelve months up to this one, across a year end', () => {
    const months = lastTwelveMonths(new Date(Date.UTC(2027, 0, 15)));
    expect(months[0]).toBe('2026-02');
    expect(months.at(-1)).toBe('2027-01');
  });
});
