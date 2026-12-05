// Offline stand-in for Neon Auth, for local development only. It serves the Better Auth endpoints
// the web app calls and signs Ed25519 JWTs the same way Neon does, so the API verifies them
// unchanged. One-time codes are printed to this terminal instead of being emailed.
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, importJWK, SignJWT } from 'jose';

if (process.env.NODE_ENV === 'production') {
  console.error('dev-auth is for local development and refuses to run in production');
  process.exit(1);
}

const authUrl = new URL(process.env.NEON_AUTH_URL ?? 'http://localhost:4400/neondb/auth');
if (!['localhost', '127.0.0.1'].includes(authUrl.hostname)) {
  console.error(`NEON_AUTH_URL points at ${authUrl.host}; dev-auth only serves localhost`);
  process.exit(1);
}
const ORIGIN = authUrl.origin;
const BASE = authUrl.pathname.replace(/\/$/, '');
const APP_ORIGIN = process.env.APP_ORIGIN ?? 'http://localhost:5173';
const STATE_FILE = new URL('../.dev-auth.json', import.meta.url);
const COOKIE = 'lf_dev_session';

const state = loadState() ?? (await freshState());
const signingKey = await importJWK(state.privateJwk, 'EdDSA');
const publicJwk = { ...state.publicJwk, kid: state.kid, alg: 'EdDSA', use: 'sig' };
const codes = new Map();

function loadState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

async function freshState() {
  const { privateKey, publicKey } = await generateKeyPair('EdDSA', {
    crv: 'Ed25519',
    extractable: true,
  });
  return {
    kid: randomBytes(6).toString('hex'),
    privateJwk: await exportJWK(privateKey),
    publicJwk: await exportJWK(publicKey),
    users: {},
    sessions: {},
  };
}

const save = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
save();

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  emailVerified: user.emailVerified,
  image: null,
  createdAt: user.createdAt,
  updatedAt: user.createdAt,
});

const sessionId = (req) => new RegExp(`${COOKIE}=([a-f0-9]+)`).exec(req.headers.cookie ?? '')?.[1];
const sessionUser = (req) => state.users[state.sessions[sessionId(req)]];

function apiToken(user) {
  return new SignJWT({ email: user.email, emailVerified: user.emailVerified, name: user.name })
    .setProtectedHeader({ alg: 'EdDSA', kid: state.kid })
    .setSubject(user.id)
    .setIssuer(ORIGIN)
    .setAudience(ORIGIN)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(signingKey);
}

function openSession(user) {
  const id = randomBytes(16).toString('hex');
  state.sessions[id] = user.email;
  save();
  return { id, cookie: `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax` };
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

async function handle(req, res) {
  const cors = {
    'access-control-allow-origin': req.headers.origin ?? APP_ORIGIN,
    'access-control-allow-credentials': 'true',
    'access-control-expose-headers': 'set-auth-jwt',
  };
  const send = (status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...cors, ...headers });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...cors,
      'access-control-allow-methods': 'GET, POST',
      'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
    });
    return res.end();
  }

  const path = new URL(req.url, ORIGIN).pathname.slice(BASE.length);
  const body = req.method === 'POST' ? await readJson(req) : {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  switch (path) {
    case '/.well-known/jwks.json':
      return send(200, { keys: [publicJwk] });

    case '/sign-up/email': {
      if (state.users[email]) {
        return send(422, { code: 'USER_ALREADY_EXISTS', message: 'User already exists' });
      }
      const user = {
        id: randomUUID(),
        email,
        name: body.name,
        password: body.password,
        emailVerified: false,
        createdAt: new Date().toISOString(),
      };
      state.users[email] = user;
      const session = openSession(user);
      return send(
        200,
        { token: session.id, user: publicUser(user) },
        { 'set-cookie': session.cookie },
      );
    }

    case '/sign-in/email': {
      const user = state.users[email];
      if (!user || user.password !== body.password) {
        return send(401, {
          code: 'INVALID_EMAIL_OR_PASSWORD',
          message: 'Invalid email or password',
        });
      }
      const session = openSession(user);
      return send(
        200,
        { token: session.id, user: publicUser(user), redirect: false },
        { 'set-cookie': session.cookie },
      );
    }

    case '/get-session': {
      const user = sessionUser(req);
      if (!user) return send(200, null);
      const now = new Date();
      return send(
        200,
        {
          session: {
            id: sessionId(req),
            token: sessionId(req),
            userId: user.id,
            expiresAt: new Date(now.getTime() + 7 * 86_400_000).toISOString(),
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
          },
          user: publicUser(user),
        },
        { 'set-auth-jwt': await apiToken(user) },
      );
    }

    case '/sign-out':
    case '/revoke-sessions': {
      const current = sessionId(req);
      const owner = state.sessions[current];
      for (const [id, holder] of Object.entries(state.sessions)) {
        if (path === '/sign-out' ? id === current : holder === owner) delete state.sessions[id];
      }
      save();
      return send(200, { success: true }, { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0` });
    }

    case '/email-otp/send-verification-otp': {
      const otp = String(randomInt(100_000, 1_000_000));
      codes.set(`${email}:${body.type}`, otp);
      console.log(`\n  Code for ${email} (${body.type}): ${otp}\n`);
      return send(200, { success: true });
    }

    case '/email-otp/verify-email':
    case '/email-otp/reset-password': {
      const type = path === '/email-otp/verify-email' ? 'email-verification' : 'forget-password';
      const user = state.users[email];
      if (!user || codes.get(`${email}:${type}`) !== body.otp) {
        return send(400, { code: 'INVALID_OTP', message: 'Invalid OTP' });
      }
      codes.delete(`${email}:${type}`);
      if (type === 'email-verification') user.emailVerified = true;
      else user.password = body.password;
      save();
      return send(200, { status: true, user: publicUser(user) });
    }

    case '/sign-in/social':
      return send(200, { url: `${APP_ORIGIN}/sign-in?error=google`, redirect: true });

    default:
      return send(404, { message: 'Not found' });
  }
}

// Bind loopback only, on both address families, so "localhost" resolves either way.
const port = Number(authUrl.port || 80);
for (const host of ['127.0.0.1', '::1']) {
  createServer(handle)
    .on('error', (error) => console.error(`dev-auth could not listen on ${host}: ${error.message}`))
    .listen(port, host);
}
console.log(`dev-auth serving ${ORIGIN}${BASE} (codes are printed here)`);
