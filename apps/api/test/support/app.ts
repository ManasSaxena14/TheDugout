import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import pg from 'pg';
import { createApp } from '../../src/app.factory.js';
import { loadEnv } from '../../src/config/env.js';
import { EmailTransport, type OutgoingEmail } from '../../src/email/transport.js';
import type { MemoryTransport } from '../../src/email/transports.js';
import { FakeNeonAuth, type Identity } from './fake-neon-auth.js';

export const APP_ORIGIN = 'http://localhost:5173';

export interface TestApp {
  app: NestFastifyApplication;
  mailbox: MemoryTransport;
  db: pg.Pool;
  auth: FakeNeonAuth;
  close(): Promise<void>;
}

// Requires running PostgreSQL and Redis servers (see README). Each app gets its own Redis
// key prefix, so rate limits and caches never leak between test files.
// Pass a running `auth` to start several nodes of one deployment that accept the same tokens.
export async function startTestApp(
  overrides: NodeJS.ProcessEnv = {},
  shared: { auth?: FakeNeonAuth } = {},
): Promise<TestApp> {
  const auth = shared.auth ?? new FakeNeonAuth();
  if (!shared.auth) await auth.start();
  const env = loadEnv({
    ...process.env,
    NEON_AUTH_URL: auth.authUrl,
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    APP_ORIGIN,
    EMAIL_TRANSPORT: 'memory',
    EMAIL_POLL_INTERVAL_MS: '50',
    // Lots come up only when a test asks, unless it turns the automatic flow on itself
    LIVE_AUTO_NEXT: 'false',
    REDIS_KEY_PREFIX: `test:${randomBytes(4).toString('hex')}:`,
    // Tests never call Groq; they check the plain fallbacks, which say the same facts
    GROQ_API_KEY: '',
    ...overrides,
  });
  const app = await createApp(env);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  const db = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 });
  return {
    app,
    mailbox: app.get<EmailTransport, MemoryTransport>(EmailTransport),
    db,
    auth,
    async close() {
      await app.close();
      await db.end();
      if (!shared.auth) await auth.stop();
    },
  };
}

export const uniqueEmail = (label = 'user') =>
  `${label}.${randomBytes(5).toString('hex')}@example.test`;

export async function waitForEmail(
  mailbox: MemoryTransport,
  to: string,
  match: (email: OutgoingEmail) => boolean = () => true,
  timeoutMs = 4000,
): Promise<OutgoingEmail> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = mailbox.sent.filter((email) => email.to === to && match(email)).at(-1);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No email to ${to} within ${timeoutMs} ms`);
}

export const tokenFrom = (email: OutgoingEmail): string => {
  const match = /#token=([A-Za-z0-9_-]{43})/.exec(email.text);
  if (!match) throw new Error(`No token in email: ${email.subject}`);
  return match[1]!;
};

// A browser stand-in: carries the user's Neon Auth token and comes from its own IP address
export class Browser {
  readonly ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

  constructor(
    private readonly app: NestFastifyApplication,
    public token?: string,
  ) {}

  async request(
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return this.app.inject({
      method,
      url,
      remoteAddress: this.ip,
      headers: {
        ...(this.token && { authorization: `Bearer ${this.token}` }),
        ...(body !== undefined && { 'content-type': 'application/json' }),
        'user-agent': 'TestBrowser/1.0',
        ...headers,
      },
      ...(body !== undefined && { payload: JSON.stringify(body) }),
    });
  }

  get = (url: string) => this.request('GET', url);
  post = (url: string, body: unknown = {}) => this.request('POST', url, body);
  patch = (url: string, body: unknown) => this.request('PATCH', url, body);
  delete = (url: string, body?: unknown) => this.request('DELETE', url, body);
}

// Signs a new user in through the fake Neon Auth and returns their browser
export async function signUp(
  testApp: TestApp,
  email = uniqueEmail(),
  displayName = 'Test Player',
  identity: Partial<Identity> = {},
): Promise<{ browser: Browser; email: string; userId: string }> {
  const userId = identity.id ?? randomUUID();
  const token = await testApp.auth.token({ id: userId, email, name: displayName, ...identity });
  const browser = new Browser(testApp.app, token);
  const me = await browser.get('/api/me');
  if (me.statusCode !== 200) throw new Error(`Sign-in failed: ${me.body}`);
  return { browser, email, userId };
}
