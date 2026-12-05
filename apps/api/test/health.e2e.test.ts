import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { livenessReportSchema, readinessReportSchema } from '@leagueforge/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { loadEnv } from '../src/config/env.js';

// Requires running PostgreSQL and Redis servers (see README)
const baseEnv = {
  NEON_AUTH_URL: 'http://127.0.0.1:9/neondb/auth',
  ...process.env,
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  EMAIL_TRANSPORT: 'memory',
};

async function startApp(overrides: NodeJS.ProcessEnv = {}): Promise<NestFastifyApplication> {
  const app = await createApp(loadEnv({ ...baseEnv, ...overrides }));
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

describe('health endpoints', () => {
  let app: NestFastifyApplication;

  beforeAll(async () => {
    app = await startApp();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('reports liveness', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health/live' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    livenessReportSchema.parse(response.json());
  });

  it('reports readiness against real PostgreSQL and Redis', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/health/ready' });

    expect(readinessReportSchema.parse(response.json())).toMatchObject({
      status: 'ok',
      dependencies: { postgres: { status: 'up' }, redis: { status: 'up' } },
    });
    expect(response.statusCode).toBe(200);
  });

  it('returns a request ID and reuses a safe one from the caller', async () => {
    const generated = await app.inject({ method: 'GET', url: '/api/health/live' });
    const reused = await app.inject({
      method: 'GET',
      url: '/api/health/live',
      headers: { 'x-request-id': 'trace-42' },
    });

    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(reused.headers['x-request-id']).toBe('trace-42');
  });

  it('replaces an unsafe request ID', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/health/live',
      headers: { 'x-request-id': 'bad id {"level":60}' },
    });

    expect(response.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers unknown routes with 404', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/unknown' });

    expect(response.statusCode).toBe(404);
  });
});

describe('readiness during an outage', () => {
  // Nothing listens on port 1
  it.each([
    ['postgres', { DATABASE_URL: 'postgresql://localhost:1/leagueforge' }],
    ['redis', { REDIS_URL: 'redis://localhost:1' }],
  ] as const)('returns 503 when %s is unreachable, while staying live', async (name, env) => {
    const app = await startApp({ ...env, DEPENDENCY_TIMEOUT_MS: '500' });
    try {
      const ready = await app.inject({ method: 'GET', url: '/api/health/ready' });
      const live = await app.inject({ method: 'GET', url: '/api/health/live' });

      expect(ready.statusCode).toBe(503);
      expect(readinessReportSchema.parse(ready.json()).dependencies[name].status).toBe('down');
      expect(live.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
