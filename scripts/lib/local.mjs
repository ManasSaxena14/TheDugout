// Helpers shared by the load test and the demo. Both run only against a local stack signed in
// through the offline Neon Auth stand-in (npm run dev:auth): tokens are signed with its key, read
// from apps/api/.dev-auth.json, so no password is ever needed or stored.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { parseEnv } from 'node:util';
import { importJWK, SignJWT } from 'jose';
import { io } from 'socket.io-client';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function localEnv() {
  try {
    return parseEnv(readFileSync(join(root, '.env'), 'utf8'));
  } catch {
    return {};
  }
}

const env = { ...localEnv(), ...process.env };
const authUrl = new URL(env.NEON_AUTH_URL ?? 'http://localhost:4400/neondb/auth');
if (!['localhost', '127.0.0.1'].includes(authUrl.hostname)) {
  throw new Error('These tools only run against the local sign-in stand-in (npm run dev:auth)');
}

// The origin the API accepts writes from: the cluster's own address when the target is the local
// cluster (npm run cluster), otherwise the web app's
function originFor(base) {
  try {
    const cluster = JSON.parse(readFileSync(join(root, '.cluster/nodes.json'), 'utf8')).origin;
    if (new URL(base).origin === cluster) return cluster;
  } catch {
    // No cluster running
  }
  return env.APP_ORIGIN ?? 'http://localhost:5173';
}

let signer;
async function key() {
  if (!signer) {
    const state = JSON.parse(readFileSync(join(root, 'apps/api/.dev-auth.json'), 'utf8'));
    signer = { kid: state.kid, key: await importJWK(state.privateJwk, 'EdDSA') };
  }
  return signer;
}

async function tokenFor(user) {
  const { kid, key: signing } = await key();
  return new SignJWT({ email: user.email, emailVerified: true, name: user.name })
    .setProtectedHeader({ alg: 'EdDSA', kid })
    .setSubject(user.id)
    .setIssuer(authUrl.origin)
    .setAudience(authUrl.origin)
    .setIssuedAt()
    .setExpirationTime('2h')
    .sign(signing);
}

export const newUser = (label) => {
  const id = randomUUID();
  return { id, email: `${label}.${id.slice(0, 8)}@example.test`, name: label };
};

// A tiny client for the HTTP API, carrying one user's token
export async function client(base, user) {
  const token = await tokenFor(user);
  const call = async (method, path, body) => {
    const response = await fetch(new URL(path, base), {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        origin: originFor(base),
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    if (!response.ok) {
      throw new Error(`${method} ${path} → ${response.status} ${data?.error?.message ?? text}`);
    }
    return data;
  };
  await call('GET', '/api/me');
  return {
    token,
    get: (path) => call('GET', path),
    post: (path, body = {}) => call('POST', path, body),
    patch: (path, body) => call('PATCH', path, body),
  };
}

// Creates a league and an auction from a preset and starts it; returns the paths it needs
export async function startAuction(
  api,
  { presetId = 'sample-league', name, format = 'open', orgId: existing, purse },
) {
  const orgId =
    existing ?? (await api.post('/api/orgs', { name: `${name} league` })).organization.id;
  let { auction } = await api.post(`/api/orgs/${orgId}/auctions`, { name, presetId });
  const base = `/api/orgs/${orgId}/auctions/${auction.id}`;
  if (format !== 'open' || purse) {
    ({ auction } = await api.patch(base, {
      expectedVersion: auction.version,
      rules: { ...auction.rules, format, ...(purse && { purse }) },
    }));
  }
  await api.post(`${base}/status`, { status: 'ready', expectedVersion: auction.version });
  await api.post(`${base}/live/start`);
  return { orgId, auction, base };
}

export function connectLive(base, token) {
  return io(base, {
    path: '/api/live',
    transports: ['websocket'],
    auth: { token },
    extraHeaders: { origin: originFor(base) },
  });
}

export const nextBid = (price, increments) => {
  const band = increments.find((b) => b.upTo === null || price < b.upTo) ?? increments.at(-1);
  return price + band.step;
};

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
