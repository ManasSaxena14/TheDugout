import { describe, expect, it } from 'vitest';
import { InvalidEnvError, loadEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://localhost:5432/dugout',
  REDIS_URL: 'redis://localhost:6379',
  NEON_AUTH_URL: 'https://ep-test.neonauth.example.com/neondb/auth',
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    expect(loadEnv(valid)).toEqual({
      ...valid,
      NODE_ENV: 'development',
      HOST: '127.0.0.1',
      PORT: 4000,
      REDIS_KEY_PREFIX: 'dg:',
      LOG_LEVEL: 'info',
      DEPENDENCY_TIMEOUT_MS: 2000,
      DB_CONNECT_TIMEOUT_MS: 10_000,
      TRUST_PROXY: false,
      NODE_ID: expect.stringMatching(/^[A-Za-z0-9._-]+-\d+$/) as string,
      SHUTDOWN_DRAIN_MS: 1000,
      SHUTDOWN_TIMEOUT_MS: 15_000,
      APP_ORIGIN: 'http://localhost:5173',
      EMAIL_TRANSPORT: 'log',
      EMAIL_FROM: 'The Dugout <no-reply@dugout.local>',
      EMAIL_POLL_INTERVAL_MS: 60_000,
      LIVE_OPEN_MS: 15_000,
      LIVE_EXTEND_MS: 10_000,
      LIVE_AUTO_NEXT: true,
      LIVE_NEXT_MS: 0,
      LIVE_SALE_MS: 3800,
      LIVE_WORKER_INTERVAL_MS: 1000,
      LIVE_RETRY_IDLE_MS: 3000,
      LIVE_MAX_DELIVERIES: 5,
      LIVE_SNAPSHOT_EVERY: 50,
      GROQ_MODEL: 'openai/gpt-oss-120b',
      GROQ_FAST_MODEL: 'openai/gpt-oss-20b',
    });
  });

  it('converts numeric values', () => {
    const env = loadEnv({ ...valid, PORT: '8080', DEPENDENCY_TIMEOUT_MS: '500' });
    expect(env.PORT).toBe(8080);
    expect(env.DEPENDENCY_TIMEOUT_MS).toBe(500);
  });

  it('accepts a TLS Redis URL', () => {
    expect(loadEnv({ ...valid, REDIS_URL: 'rediss://cache.example.com:6380' }).REDIS_URL).toBe(
      'rediss://cache.example.com:6380',
    );
  });

  it('names every missing variable', () => {
    expect(() => loadEnv({})).toThrow(InvalidEnvError);
    expect(() => loadEnv({})).toThrow(
      /DATABASE_URL: is required[\s\S]*REDIS_URL: is required[\s\S]*NEON_AUTH_URL: is required/,
    );
  });

  it.each([
    ['DATABASE_URL', 'mysql://localhost/db'],
    ['REDIS_URL', 'http://localhost:6379'],
    ['PORT', '70000'],
    ['LOG_LEVEL', 'verbose'],
    ['NODE_ENV', 'staging'],
    ['NEON_AUTH_URL', 'not a url'],
    ['APP_ORIGIN', 'ftp://example.com'],
    ['TRUST_PROXY', 'yes'],
  ])('rejects an invalid %s', (name, value) => {
    expect(() => loadEnv({ ...valid, [name]: value })).toThrow(new RegExp(name));
  });

  it('never echoes a rejected value', () => {
    const secret = 'mysql://admin:s3cret@db.internal/app';
    expect(() => loadEnv({ ...valid, DATABASE_URL: secret })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret') as string }),
    );
  });

  it('normalises the app origin', () => {
    expect(loadEnv({ ...valid, APP_ORIGIN: 'https://dugout.app/path/' }).APP_ORIGIN).toBe(
      'https://dugout.app',
    );
  });

  it('requires SMTP settings when sending real email', () => {
    expect(() => loadEnv({ ...valid, EMAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_URL/);
  });

  it('refuses unsafe production settings', () => {
    expect(() =>
      loadEnv({
        ...valid,
        NODE_ENV: 'production',
        EMAIL_TRANSPORT: 'log',
        NEON_AUTH_URL: 'http://localhost:9999',
      }),
    ).toThrow(/EMAIL_TRANSPORT[\s\S]*APP_ORIGIN[\s\S]*NEON_AUTH_URL/);
  });

  it('runs production without email unless an SMTP server is given', () => {
    const production = {
      ...valid,
      NODE_ENV: 'production',
      APP_ORIGIN: 'https://dugout.app',
    };
    expect(loadEnv(production).EMAIL_TRANSPORT).toBe('off');
    expect(
      loadEnv({ ...production, SMTP_URL: 'smtp://user:pass@smtp.example.com:2525' })
        .EMAIL_TRANSPORT,
    ).toBe('smtp');
  });
});
