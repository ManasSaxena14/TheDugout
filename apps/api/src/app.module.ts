import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { AuctionsModule } from './auctions/auctions.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { ErrorFilter } from './common/error.filter.js';
import { ConfigModule } from './config/config.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { EmailModule } from './email/email.module.js';
import { HealthModule } from './health/health.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { TournamentsModule } from './tournaments/tournaments.module.js';
import { UsageModule } from './usage/usage.module.js';
import { LifecycleModule } from './lifecycle/lifecycle.module.js';
import { LiveModule } from './live/live.module.js';
import { MetricsModule } from './metrics/metrics.module.js';
import { loggerOptions } from './logging/logger.options.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { RateLimitGuard } from './rate-limit/rate-limit.guard.js';
import { RateLimitModule } from './rate-limit/rate-limit.module.js';
import { RedisModule } from './redis/redis.module.js';
import { SameOriginGuard } from './security/same-origin.guard.js';

@Module({})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigModule.forRoot(env),
        LifecycleModule,
        MetricsModule,
        LoggerModule.forRoot(loggerOptions(env)),
        DatabaseModule,
        RedisModule,
        AuditModule,
        RateLimitModule,
        EmailModule,
        AuthModule,
        OrganizationsModule,
        AuctionsModule,
        LiveModule,
        InsightsModule,
        TournamentsModule,
        UsageModule,
        HealthModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: ErrorFilter },
        // Order matters: reject cross-site writes, then identify the caller, then meter them
        { provide: APP_GUARD, useClass: SameOriginGuard },
        { provide: APP_GUARD, useExisting: AuthGuard },
        { provide: APP_GUARD, useClass: RateLimitGuard },
      ],
    };
  }
}
