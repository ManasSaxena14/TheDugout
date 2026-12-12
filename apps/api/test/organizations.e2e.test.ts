import type { QueryResultRow } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Browser } from './support/app.js';
import {
  APP_ORIGIN,
  signUp,
  startTestApp,
  type TestApp,
  tokenFrom,
  uniqueEmail,
  waitForEmail,
} from './support/app.js';

let t: TestApp;

beforeAll(async () => {
  t = await startTestApp();
});

afterAll(async () => {
  await t?.close();
});

interface Org {
  id: string;
  slug: string;
  role: string;
  memberCount?: number;
}

const createOrg = async (browser: Browser, name = 'Mumbai Premier League') => {
  const response = await browser.post('/api/orgs', { name });
  expect(response.statusCode).toBe(201);
  return response.json<{ organization: Org }>().organization;
};

// Invites a fresh account into the organisation with the given role and returns it signed in
async function addMember(owner: Browser, orgId: string, role: string) {
  const member = await signUp(t);
  const invited = await owner.post(`/api/orgs/${orgId}/invitations`, { email: member.email, role });
  expect(invited.statusCode).toBe(201);
  const token = tokenFrom(
    await waitForEmail(t.mailbox, member.email, (m) => m.subject.includes('invited')),
  );
  expect((await member.browser.post('/api/invitations/accept', { token })).statusCode).toBe(200);
  return member;
}

describe('organisations', () => {
  it('makes the creator its owner', async () => {
    const { browser } = await signUp(t);
    const org = await createOrg(browser, 'Pune Weekend League');

    expect(org).toMatchObject({ role: 'owner', memberCount: 1 });
    expect(org.slug).toMatch(/^pune-weekend-league-[a-z0-9]{5}$/);
    const listed = (await browser.get('/api/orgs')).json<{ organizations: Org[] }>();
    expect(listed.organizations.map((o) => o.id)).toContain(org.id);
  });

  it('hides every organisation from people outside it', async () => {
    const owner = await signUp(t);
    const outsider = await signUp(t);
    const org = await createOrg(owner.browser);

    for (const [method, path] of [
      ['GET', `/api/orgs/${org.id}`],
      ['GET', `/api/orgs/${org.id}/members`],
      ['GET', `/api/orgs/${org.id}/invitations`],
      ['GET', `/api/orgs/${org.id}/audit-events`],
      ['PATCH', `/api/orgs/${org.id}`],
      ['DELETE', `/api/orgs/${org.id}`],
    ] as const) {
      const response = await outsider.browser.request(
        method,
        path,
        method === 'GET' ? undefined : {},
      );
      expect(response.statusCode, `${method} ${path}`).toBe(404);
    }
    const listed = (await outsider.browser.get('/api/orgs')).json<{ organizations: Org[] }>();
    expect(listed.organizations).toEqual([]);
  });

  it('treats malformed IDs as missing', async () => {
    const { browser } = await signUp(t);
    expect((await browser.get('/api/orgs/not-a-uuid')).statusCode).toBe(404);
  });

  it('renames for organisers and deletes only with the exact ID', async () => {
    const { browser } = await signUp(t);
    const org = await createOrg(browser);

    const renamed = await browser.patch(`/api/orgs/${org.id}`, { name: 'Renamed League' });
    expect(renamed.json()).toMatchObject({ organization: { name: 'Renamed League' } });

    expect((await browser.delete(`/api/orgs/${org.id}`, { confirmSlug: 'wrong' })).statusCode).toBe(
      400,
    );
    expect(
      (await browser.delete(`/api/orgs/${org.id}`, { confirmSlug: org.slug })).statusCode,
    ).toBe(204);
    expect((await browser.get(`/api/orgs/${org.id}`)).statusCode).toBe(404);
  });
});

describe('invitations', () => {
  it('lets the invited address preview and accept, once', async () => {
    const owner = await signUp(t, uniqueEmail(), 'Ravi Owner');
    const org = await createOrg(owner.browser, 'Chennai Club');
    const invitee = await signUp(t);

    const created = await owner.browser.post(`/api/orgs/${org.id}/invitations`, {
      email: invitee.email,
      role: 'auctioneer',
    });
    const token = tokenFrom(
      await waitForEmail(t.mailbox, invitee.email, (m) => m.subject.includes('invited')),
    );
    expect(created.json()).toMatchObject({
      invitation: { emailed: true, link: `${APP_ORIGIN}/invitations#token=${token}` },
    });

    const preview = await invitee.browser.post('/api/invitations/preview', { token });
    expect(preview.json()).toMatchObject({
      invitation: { organizationName: 'Chennai Club', role: 'auctioneer', invitedBy: 'Ravi Owner' },
    });

    const accepted = await invitee.browser.post('/api/invitations/accept', { token });
    expect(accepted.json()).toMatchObject({ organization: { id: org.id, role: 'auctioneer' } });
    expect((await invitee.browser.post('/api/invitations/accept', { token })).statusCode).toBe(400);

    const members = (await owner.browser.get(`/api/orgs/${org.id}/members`)).json<{
      members: { email: string; role: string }[];
    }>();
    expect(members.members.map((m) => m.role)).toEqual(['owner', 'auctioneer']);
  });

  it('hands the organiser the link when no email server is set', async () => {
    const offline = await startTestApp({ EMAIL_TRANSPORT: 'off' });
    try {
      const owner = await signUp(offline);
      const org = await createOrg(owner.browser);
      const invitee = await signUp(offline);

      const created = await owner.browser.post(`/api/orgs/${org.id}/invitations`, {
        email: invitee.email,
        role: 'viewer',
      });
      const { link, emailed } = created.json<{
        invitation: { link: string; emailed: boolean };
      }>().invitation;
      expect(emailed).toBe(false);
      const queued = await offline.db.query('SELECT 1 FROM email_outbox WHERE recipient = $1', [
        invitee.email,
      ]);
      expect(queued.rowCount).toBe(0);

      const token = new URL(link).hash.slice('#token='.length);
      const accepted = await invitee.browser.post('/api/invitations/accept', { token });
      expect(accepted.json()).toMatchObject({ organization: { id: org.id, role: 'viewer' } });
    } finally {
      await offline.close();
    }
  });

  it('refuses an invitation used by a different account', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const intended = uniqueEmail('intended');
    const other = await signUp(t);

    await owner.browser.post(`/api/orgs/${org.id}/invitations`, {
      email: intended,
      role: 'viewer',
    });
    const token = tokenFrom(await waitForEmail(t.mailbox, intended));
    const response = await other.browser.post('/api/invitations/accept', { token });

    expect(response.statusCode).toBe(403);
    expect((await other.browser.get(`/api/orgs/${org.id}`)).statusCode).toBe(404);
  });

  it('replaces an earlier invitation and honours revocation', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const email = uniqueEmail('invitee');

    await owner.browser.post(`/api/orgs/${org.id}/invitations`, { email, role: 'viewer' });
    const first = tokenFrom(await waitForEmail(t.mailbox, email));
    const second = await owner.browser.post(`/api/orgs/${org.id}/invitations`, {
      email,
      role: 'team_owner',
    });
    const secondToken = tokenFrom(
      await waitForEmail(t.mailbox, email, (m) => !m.text.includes(first)),
    );

    expect(
      (await owner.browser.post('/api/invitations/preview', { token: first })).statusCode,
    ).toBe(400);
    const pending = (await owner.browser.get(`/api/orgs/${org.id}/invitations`)).json<{
      invitations: { id: string; role: string }[];
    }>();
    expect(pending.invitations).toHaveLength(1);
    expect(pending.invitations[0]!.role).toBe('team_owner');

    const id = second.json<{ invitation: { id: string } }>().invitation.id;
    expect((await owner.browser.delete(`/api/orgs/${org.id}/invitations/${id}`)).statusCode).toBe(
      204,
    );
    expect(
      (await owner.browser.post('/api/invitations/preview', { token: secondToken })).statusCode,
    ).toBe(400);
  });

  it('will not invite someone who is already a member', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const response = await owner.browser.post(`/api/orgs/${org.id}/invitations`, {
      email: owner.email,
      role: 'viewer',
    });
    expect(response.statusCode).toBe(409);
  });
});

describe('roles', () => {
  it('limits what each role can do', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const organiser = await addMember(owner.browser, org.id, 'organiser');
    const auctioneer = await addMember(owner.browser, org.id, 'auctioneer');
    const viewer = await addMember(owner.browser, org.id, 'viewer');

    // Auctioneers read members but cannot manage anyone
    expect((await auctioneer.browser.get(`/api/orgs/${org.id}/members`)).statusCode).toBe(200);
    expect(
      (
        await auctioneer.browser.post(`/api/orgs/${org.id}/invitations`, {
          email: uniqueEmail(),
          role: 'viewer',
        })
      ).statusCode,
    ).toBe(403);
    expect((await auctioneer.browser.get(`/api/orgs/${org.id}/audit-events`)).statusCode).toBe(403);

    // Organisers manage lower roles, never peers or themselves
    expect(
      (
        await organiser.browser.patch(`/api/orgs/${org.id}/members/${viewer.userId}`, {
          role: 'team_owner',
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await organiser.browser.patch(`/api/orgs/${org.id}/members/${viewer.userId}`, {
          role: 'organiser',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await organiser.browser.patch(`/api/orgs/${org.id}/members/${organiser.userId}`, {
          role: 'viewer',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await organiser.browser.patch(`/api/orgs/${org.id}/members/${owner.userId}`, {
          role: 'viewer',
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await organiser.browser.delete(`/api/orgs/${org.id}`, { confirmSlug: org.slug })).statusCode,
    ).toBe(403);

    // Ownership changes hands only through a transfer
    expect(
      (
        await owner.browser.patch(`/api/orgs/${org.id}/members/${organiser.userId}`, {
          role: 'owner',
        })
      ).statusCode,
    ).toBe(403);
    expect((await owner.browser.post(`/api/orgs/${org.id}/leave`)).statusCode).toBe(409);
  });

  it('transfers ownership and keeps exactly one owner', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const successor = await addMember(owner.browser, org.id, 'organiser');

    expect(
      (
        await owner.browser.post(`/api/orgs/${org.id}/transfer-ownership`, {
          userId: successor.userId,
        })
      ).statusCode,
    ).toBe(204);

    const members = (await successor.browser.get(`/api/orgs/${org.id}/members`)).json<{
      members: { userId: string; role: string }[];
    }>();
    expect(members.members.filter((m) => m.role === 'owner').map((m) => m.userId)).toEqual([
      successor.userId,
    ]);
    expect((await owner.browser.post(`/api/orgs/${org.id}/leave`)).statusCode).toBe(204);
    expect((await owner.browser.get(`/api/orgs/${org.id}`)).statusCode).toBe(404);
  });

  it('removes members, who then lose access immediately', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const member = await addMember(owner.browser, org.id, 'team_owner');

    expect(
      (await owner.browser.delete(`/api/orgs/${org.id}/members/${member.userId}`)).statusCode,
    ).toBe(204);
    expect((await member.browser.get(`/api/orgs/${org.id}`)).statusCode).toBe(404);
  });
});

describe('audit trail', () => {
  it('records who did what, newest first, for this organisation only', async () => {
    const owner = await signUp(t);
    const org = await createOrg(owner.browser);
    const other = await createOrg(owner.browser, 'Another League');
    await owner.browser.patch(`/api/orgs/${org.id}`, { name: 'Renamed Once' });

    const { events } = (await owner.browser.get(`/api/orgs/${org.id}/audit-events`)).json<{
      events: { action: string; targetId: string }[];
    }>();
    expect(events.map((e) => e.action)).toEqual(['org.renamed', 'org.created']);
    expect(events.some((e) => e.targetId === other.id)).toBe(false);
  });
});

describe('row-level security', () => {
  // Queries the database as the application does, but with deliberately missing tenant filters
  async function asTenant<T extends QueryResultRow = QueryResultRow>(
    context: { userId?: string; orgId?: string },
    sql: string,
  ) {
    const client = await t.db.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `SELECT set_config('app.user_id', $1, true), set_config('app.org_id', $2, true)`,
        [context.userId ?? '', context.orgId ?? ''],
      );
      const result = await client.query<T>(sql);
      await client.query('ROLLBACK');
      return result.rows;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  it('shows an unfiltered query only the current tenant', async () => {
    const roles = await t.db.query<{ bypass: boolean }>(
      'SELECT rolsuper OR rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user',
    );
    if (roles.rows[0]!.bypass) {
      console.warn('Skipped: the test database role bypasses row-level security');
      return;
    }

    const alice = await signUp(t);
    const bob = await signUp(t);
    const aliceOrg = await createOrg(alice.browser);
    const bobOrg = await createOrg(bob.browser);

    const visibleToBob = await asTenant<{ id: string }>(
      { userId: bob.userId },
      'SELECT id FROM organizations',
    );
    expect(visibleToBob.map((row) => row.id)).toEqual([bobOrg.id]);

    const inBobsOrg = await asTenant<{ organization_id: string }>(
      { userId: bob.userId, orgId: bobOrg.id },
      'SELECT organization_id FROM memberships',
    );
    expect(new Set(inBobsOrg.map((row) => row.organization_id))).toEqual(new Set([bobOrg.id]));

    expect(await asTenant({}, 'SELECT id FROM organizations')).toEqual([]);
    expect(await asTenant({}, 'SELECT * FROM invitations')).toEqual([]);

    await expect(
      asTenant(
        { userId: bob.userId, orgId: bobOrg.id },
        `INSERT INTO memberships (organization_id, user_id, role) VALUES ('${aliceOrg.id}', '${bob.userId}', 'owner')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
