import { Logger } from '@nestjs/common';
import { readinessReportSchema } from '@leagueforge/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../config/env.js';
import type { Lifecycle } from '../lifecycle/lifecycle.service.js';
import { HealthService, type HealthIndicators } from './health.service.js';

const env = loadEnv({
  DATABASE_URL: 'postgresql://localhost:5432/leagueforge',
  REDIS_URL: 'redis://localhost:6379',
  NEON_AUTH_URL: 'https://ep-test.neonauth.example.com/neondb/auth',
  DEPENDENCY_TIMEOUT_MS: '100',
});

const up = { ping: () => Promise.resolve() };
const failing = { ping: () => Promise.reject(new Error('connection refused')) };
const hanging = { ping: () => new Promise<void>(() => {}) };

const check = (indicators: HealthIndicators) => new HealthService(indicators, env).checkReadiness();

describe('HealthService', () => {
  // Failed checks log warnings, which are expected here
  beforeAll(() => Logger.overrideLogger(false));

  it('is ready when every dependency answers', async () => {
    const report = await check({ postgres: up, redis: up });

    expect(readinessReportSchema.parse(report)).toEqual(report);
    expect(report.status).toBe('ok');
  });

  it('reports only the failing dependency as down', async () => {
    const report = await check({ postgres: up, redis: failing });

    expect(report.status).toBe('unavailable');
    expect(report.dependencies.postgres.status).toBe('up');
    expect(report.dependencies.redis.status).toBe('down');
  });

  it('does not wait forever for a dependency that hangs', async () => {
    const report = await check({ postgres: hanging, redis: up });

    expect(report.dependencies.postgres.status).toBe('down');
    expect(report.dependencies.postgres.latencyMs).toBeGreaterThanOrEqual(90);
    expect(report.dependencies.postgres.latencyMs).toBeLessThan(1000);
  });

  it('reports a draining node as not ready even when its dependencies are up', async () => {
    const draining = { isDraining: true } as Lifecycle;
    const report = await new HealthService(
      { postgres: up, redis: up },
      env,
      draining,
    ).checkReadiness();

    expect(report.status).toBe('draining');
    expect(report.dependencies.redis.status).toBe('up');
  });

  it('keeps failure details out of the report', async () => {
    const report = await check({ postgres: failing, redis: up });

    expect(JSON.stringify(report)).not.toContain('connection refused');
  });
});
