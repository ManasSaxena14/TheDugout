import { randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { LIVE_SOCKET_PATH } from '@thedugout/shared';
import { io } from 'socket.io-client';
import { type Browser, expect, type Page } from '@playwright/test';

export interface Guest {
  page: Page;
  token: string;
  // Calls the API as this guest
  api: <T = unknown>(method: string, path: string, body?: unknown) => Promise<T>;
}

// A browser for one visitor, from an address of its own
export function visitor(browser: Browser) {
  const octet = () => Math.floor(Math.random() * 254) + 1;
  return browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-for': `10.${octet()}.${octet()}.${octet()}` },
  });
}

// A fresh browser session signed in as a guest through the landing page, as a visitor would
export async function guest(browser: Browser): Promise<Guest> {
  const context = await visitor(browser);
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it as a guest' }).first().click();
  await expect(page.getByText(/^Hey /)).toBeVisible();
  const token = await page.evaluate(
    () => (JSON.parse(localStorage.getItem('dg:guest') ?? '{}') as { token: string }).token,
  );
  return { page, token, api: caller(page, token) };
}

export function caller(page: Page, token: string) {
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await page.request.fetch(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      data: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
    const text = await response.text();
    if (!response.ok()) throw new Error(`${method} ${path} → ${response.status()}: ${text}`);
    return (text ? JSON.parse(text) : null) as T;
  };
}

interface AuctionShape {
  id: string;
  version: number;
  joinCode: string;
  rules: Record<string, unknown>;
  franchises: { id: string; name: string; code: string }[];
}

// An organisation and a small cricket auction from scratch: two teams and a few players each
export async function smallAuction(
  host: Guest,
  options: {
    name: string;
    teams: [string, string][];
    players: string[];
    tournament?: unknown;
    squadMax?: number;
  },
) {
  const { organization } = await host.api<{ organization: { id: string } }>('POST', '/api/orgs', {
    name: `${options.name} league`,
  });
  const created = await host.api<{ auction: AuctionShape }>(
    'POST',
    `/api/orgs/${organization.id}/auctions`,
    {
      name: options.name,
      sport: 'cricket',
      ...(options.tournament ? { tournament: options.tournament } : {}),
    },
  );
  const base = `/api/orgs/${organization.id}/auctions/${created.auction.id}`;
  for (const [name, code] of options.teams) {
    await host.api('POST', `${base}/franchises`, {
      name,
      code,
      primaryColor: '#1971c2',
      secondaryColor: '#111111',
    });
  }
  await host.api('POST', `${base}/players/import`, {
    csv: [
      'Name,Role,Country,Capped,Base Price',
      ...options.players.map((p) => `${p},India,yes,1000000`),
    ].join('\n'),
  });
  const { auction: fresh } = await host.api<{ auction: AuctionShape }>('GET', base);
  const { auction } = await host.api<{ auction: AuctionShape }>('PATCH', base, {
    expectedVersion: fresh.version,
    rules: {
      ...fresh.rules,
      squadMin: 1,
      squadMax: options.squadMax ?? options.players.length,
      overseasMax: 1,
      bidSeconds: 10,
    },
  });
  return {
    orgId: organization.id,
    auction,
    base,
    path: `/orgs/${organization.id}/auctions/${auction.id}`,
  };
}

interface Lot {
  playerId: string;
  basePrice: number;
}

// The player under the hammer, bringing the next one up if the room is between lots
async function openLot(host: Guest, base: string): Promise<Lot> {
  const until = Date.now() + 15_000;
  while (Date.now() < until) {
    const { snapshot } = await host.api<{ snapshot: { phase: string; lot: Lot | null } }>(
      'GET',
      `${base}/live`,
    );
    if (snapshot.phase === 'bidding' && snapshot.lot) return snapshot.lot;
    if (!snapshot.lot) await host.api('POST', `${base}/live/next`).catch(() => null);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('No player came up for sale');
}

// Runs the auction through the API and the live socket, the host buying each player in turn for
// the team named, so a test starts from squads it knows
export async function runAuction(
  host: Guest,
  base: string,
  auction: AuctionShape,
  buyers: string[],
  origin: string,
) {
  await host.api('POST', `${base}/status`, { status: 'ready', expectedVersion: auction.version });
  await host.api('POST', `${base}/live/start`, { bots: [] });
  const socket = io(origin, {
    path: LIVE_SOCKET_PATH,
    transports: ['websocket'],
    auth: { token: host.token },
    extraHeaders: { origin },
  });
  try {
    const orgId = base.split('/')[3]!;
    const joined = (await socket.timeout(5000).emitWithAck('join', {
      orgId,
      auctionId: auction.id,
    })) as { ok: boolean };
    if (!joined.ok) throw new Error('The host could not join the room');
    for (const code of buyers) {
      const team = auction.franchises.find((franchise) => franchise.code === code)!;
      const lot = await openLot(host, base);
      const ack = (await socket.timeout(5000).emitWithAck('bid', {
        auctionId: auction.id,
        franchiseId: team.id,
        amount: lot.basePrice,
        requestId: randomBytes(9).toString('base64url'),
        playerId: lot.playerId,
      })) as { ok: boolean; message?: string };
      if (!ack.ok) throw new Error(`The bid for ${code} was refused: ${ack.message}`);
      await host.api('POST', `${base}/live/sold`);
    }
    await host.api('POST', `${base}/live/end`);
  } finally {
    socket.close();
  }
}

// No serious or critical accessibility problems on the page as it stands
export async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
    .analyze();
  const blocking = results.violations.filter(
    (violation) => violation.impact === 'serious' || violation.impact === 'critical',
  );
  expect(
    blocking.map(
      (violation) =>
        `${violation.id}: ${violation.nodes.map((n) => n.target.join(' ')).join(', ')}`,
    ),
  ).toEqual([]);
}
