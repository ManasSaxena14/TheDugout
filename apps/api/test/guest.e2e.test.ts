import type { AuctionDetail, CurrentUser, GuestSession } from '@leagueforge/shared';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_ORIGIN, Browser, startTestApp, type TestApp } from './support/app.js';

const SECRET = 'guest-secret-for-tests-only-0123456789';
let t: TestApp;

beforeAll(async () => {
  t = await startTestApp({ GUEST_TOKEN_SECRET: SECRET });
});

afterAll(async () => {
  await t?.close();
});

async function guest(browser = new Browser(t.app)) {
  const response = await browser.post('/api/auth/guest', {});
  expect(response.statusCode, response.body).toBe(201);
  const { session } = response.json<{ session: GuestSession }>();
  browser.token = session.token;
  return { browser, session };
}

describe('guest access', () => {
  it('signs a guest in without an account, and marks them as a guest', async () => {
    const { browser, session } = await guest();
    expect(new Date(session.expiresAt).getTime()).toBeGreaterThan(Date.now() + 11 * 3600_000);
    const me = (await browser.get('/api/me')).json<{ user: CurrentUser }>().user;
    expect(me).toMatchObject({ guest: true, emailVerified: false });
    expect(me.displayName).toMatch(/^Guest \d{4}$/);
  });

  it('lets a guest run an auction but not send invitations', async () => {
    const { browser } = await guest();
    const org = await browser.post('/api/orgs', { name: 'Guest League' });
    expect(org.statusCode).toBe(201);
    const orgId = org.json<{ organization: { id: string } }>().organization.id;
    const created = await browser.post(`/api/orgs/${orgId}/auctions`, {
      name: 'Guest auction',
      presetId: 'sample-league',
    });
    expect(created.statusCode).toBe(201);
    expect(created.json<{ auction: AuctionDetail }>().auction.franchises).toHaveLength(8);

    const invite = await browser.post(`/api/orgs/${orgId}/invitations`, {
      email: 'friend@example.test',
      role: 'viewer',
    });
    expect(invite.statusCode).toBe(403);
  });

  it('refuses a guest token signed with any other key', async () => {
    const forged = await new SignJWT({ email: 'guest-x@guest.leagueforge.invalid', name: 'Guest' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('6f1c7a52-0000-4000-8000-000000000000')
      .setIssuer('leagueforge-guest')
      .setAudience('leagueforge')
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('a-different-secret-of-enough-length!!'));
    const response = await new Browser(t.app, forged).get('/api/me');
    expect(response.statusCode).toBe(401);
  });

  it('limits how many guests one address can create', async () => {
    const browser = new Browser(t.app);
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await browser.post('/api/auth/guest', {})).statusCode);
    }
    expect(codes.slice(0, 5)).toEqual([201, 201, 201, 201, 201]);
    expect(codes.at(-1)).toBe(429);
  });

  it('refuses a guest request from another site', async () => {
    const response = await new Browser(t.app).request(
      'POST',
      '/api/auth/guest',
      {},
      { origin: 'https://evil.example' },
    );
    expect(response.statusCode).toBe(403);
    expect(APP_ORIGIN).not.toBe('https://evil.example');
  });
});
