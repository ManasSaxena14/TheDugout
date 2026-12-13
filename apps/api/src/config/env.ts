import { hostname } from 'node:os';
import { liveTiming } from '@thedugout/shared';
import { z } from 'zod';

const connectionUrl = (protocols: string[]) =>
  z.url({
    protocol: new RegExp(`^(${protocols.join('|')})$`),
    error: `must be a ${protocols.join(':// or ')}:// URL`,
  });

export const databaseEnvSchema = z.object({
  DATABASE_URL: connectionUrl(['postgres', 'postgresql']),
});

type EmailTransportName = 'log' | 'smtp' | 'memory' | 'off';

function emailTransport(env: {
  EMAIL_TRANSPORT?: EmailTransportName;
  SMTP_URL?: string;
  NODE_ENV: string;
}): EmailTransportName {
  if (env.EMAIL_TRANSPORT) return env.EMAIL_TRANSPORT;
  if (env.SMTP_URL) return 'smtp';
  return env.NODE_ENV === 'production' ? 'off' : 'log';
}

const booleanFlag = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = databaseEnvSchema
  .extend({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65535).default(4000),
    REDIS_URL: connectionUrl(['redis', 'rediss']),
    REDIS_KEY_PREFIX: z
      .string()
      .regex(/^[a-z0-9:_-]{1,32}$/, 'must be 1-32 lowercase letters, digits or :_-')
      .default('dg:'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    DEPENDENCY_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(2000),
    // How long the first database connection may take; a suspended free database wakes slowly
    DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(10_000),
    TRUST_PROXY: booleanFlag.default(false),
    // Names this process in logs and response headers, so a request can be traced to the node
    // that served it when several run behind a load balancer
    NODE_ID: z
      .string()
      .regex(/^[A-Za-z0-9._-]{1,40}$/, 'must be 1-40 letters, digits or ._-')
      .default(`${hostname().split('.')[0]!.slice(0, 30)}-${process.pid}`),
    // On shutdown: how long to keep serving while the load balancer moves traffic away, and the
    // hard limit after which the process exits whatever is still running
    SHUTDOWN_DRAIN_MS: z.coerce.number().int().min(0).max(60_000).default(1000),
    // The built web app (apps/web/dist) to serve from the same origin; unset in development,
    // where Vite serves it
    WEB_DIST: z.string().min(1).optional(),
    // Signs guest sessions. Every node must share it; without it guests are off in production,
    // and in development each process makes up its own
    GUEST_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
    // Bearer token Prometheus sends to /api/metrics; without it the endpoint is off in production
    METRICS_TOKEN: z.string().min(16, 'must be at least 16 characters').optional(),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),

    APP_ORIGIN: connectionUrl(['http', 'https'])
      .transform((value) => new URL(value).origin)
      .default('http://localhost:5173'),
    // Auth Base URL from the Neon console, e.g. https://ep-x.neonauth.region.aws.neon.tech/neondb/auth
    NEON_AUTH_URL: connectionUrl(['http', 'https']),

    // smtp sends through SMTP_URL, log prints to the console, off sends nothing and organisers pass
    // on the invite link themselves. Unset, it is smtp when SMTP_URL is set, else off in
    // production and log elsewhere.
    EMAIL_TRANSPORT: z.enum(['log', 'smtp', 'memory', 'off']).optional(),
    SMTP_URL: connectionUrl(['smtp', 'smtps']).optional(),
    EMAIL_FROM: z.string().min(3).default('The Dugout <no-reply@dugout.local>'),
    // New mail is sent the moment it is queued; this look is only a backstop for a missed one
    EMAIL_POLL_INTERVAL_MS: z.coerce.number().int().min(20).max(300_000).default(60_000),
    // How long a lot stays open, and how much time a bid leaves on the clock
    LIVE_OPEN_MS: z.coerce.number().int().min(200).max(300_000).default(liveTiming.openMs),
    LIVE_EXTEND_MS: z.coerce.number().int().min(200).max(120_000).default(liveTiming.extendMs),
    // Whether the next player comes up on their own after a hammer, and after how long; with it
    // off the auctioneer brings each player up
    LIVE_AUTO_NEXT: booleanFlag.default(true),
    LIVE_NEXT_MS: z.coerce.number().int().min(0).max(60_000).default(liveTiming.nextMs),
    LIVE_SALE_MS: z.coerce.number().int().min(0).max(20_000).default(liveTiming.saleMs),
    // The persistence worker: how often it polls while events are coming in (it rests while none
    // are), how long an unacknowledged event waits before
    // another attempt, how many attempts before it is set aside, and how often a replay is saved
    LIVE_WORKER_INTERVAL_MS: z.coerce.number().int().min(20).max(10_000).default(1000),
    LIVE_RETRY_IDLE_MS: z.coerce.number().int().min(20).max(120_000).default(3000),
    LIVE_MAX_DELIVERIES: z.coerce.number().int().min(1).max(50).default(5),
    LIVE_SNAPSHOT_EVERY: z.coerce.number().int().min(5).max(10_000).default(50),
    // Groq writes the report cards, the story of the auction, sale commentary and owners' notes,
    // and tidies uploaded sheets. Without a key every one of them falls back to plain sentences.
    GROQ_API_KEY: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined),
    GROQ_MODEL: z.string().min(1).default('openai/gpt-oss-120b'),
    // For the lines written while bidding goes on, where a quick answer matters more
    GROQ_FAST_MODEL: z.string().min(1).default('openai/gpt-oss-20b'),
  })
  .superRefine((env, ctx) => {
    const fail = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.EMAIL_TRANSPORT === 'smtp' && !env.SMTP_URL) {
      fail('SMTP_URL', 'is required when EMAIL_TRANSPORT is smtp');
    }
    if (env.NODE_ENV === 'production') {
      // Logged emails would put invitation links in the logs
      if (emailTransport(env) === 'log') fail('EMAIL_TRANSPORT', 'cannot be log in production');
      if (!env.APP_ORIGIN.startsWith('https://'))
        fail('APP_ORIGIN', 'must use https in production');
      if (!env.NEON_AUTH_URL.startsWith('https://'))
        fail('NEON_AUTH_URL', 'must use https in production');
    }
  })
  .transform((env) => ({ ...env, EMAIL_TRANSPORT: emailTransport(env) }));

export type Env = z.infer<typeof envSchema>;

export class InvalidEnvError extends Error {
  override name = 'InvalidEnvError';
}

// Reports variable names and rules only, so secrets never reach the logs
export function parseEnv<T extends z.ZodType>(schema: T, source: NodeJS.ProcessEnv): z.output<T> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;

  const problems = result.error.issues.map((issue) => {
    const name = issue.path.join('.');
    return `  ${name}: ${source[name] === undefined ? 'is required' : issue.message}`;
  });
  throw new InvalidEnvError(`Invalid environment configuration:\n${problems.join('\n')}`);
}

export const loadEnv = (source: NodeJS.ProcessEnv): Env => parseEnv(envSchema, source);
