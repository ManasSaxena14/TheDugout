import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { DependencyHealth, DependencyName, ReadinessReport } from '@leagueforge/shared';
import { withTimeout } from '../common/with-timeout.js';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { Lifecycle } from '../lifecycle/lifecycle.service.js';

export const HEALTH_INDICATORS = Symbol('HEALTH_INDICATORS');

export type HealthIndicators = Record<DependencyName, { ping(): Promise<void> }>;

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @Inject(HEALTH_INDICATORS) private readonly indicators: HealthIndicators,
    @Inject(ENV) private readonly env: Env,
    @Optional() private readonly lifecycle?: Lifecycle,
  ) {}

  async checkReadiness(): Promise<ReadinessReport> {
    const [postgres, redis] = await Promise.all([this.probe('postgres'), this.probe('redis')]);
    const healthy = postgres.status === 'up' && redis.status === 'up';
    return {
      status: this.lifecycle?.isDraining ? 'draining' : healthy ? 'ok' : 'unavailable',
      node: this.env.NODE_ID,
      checkedAt: new Date().toISOString(),
      dependencies: { postgres, redis },
    };
  }

  private async probe(name: DependencyName): Promise<DependencyHealth> {
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    try {
      await withTimeout(this.indicators[name].ping(), this.env.DEPENDENCY_TIMEOUT_MS);
      return { status: 'up', latencyMs: elapsed() };
    } catch (error) {
      // The reason is logged but never returned: it can reveal internal hosts
      const reason = error instanceof Error ? error.message || error.name : String(error);
      this.logger.warn(`${name} health check failed: ${reason}`);
      return { status: 'down', latencyMs: elapsed() };
    }
  }
}
