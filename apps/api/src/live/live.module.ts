import { Module } from '@nestjs/common';
import { AuctionsModule } from '../auctions/auctions.module.js';
import { InsightsModule } from '../insights/insights.module.js';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import { BotService } from './bots.js';
import { EventLogService } from './event-log.service.js';
import { HammerService } from './hammer.service.js';
import { LiveController } from './live.controller.js';
import { LiveGateway } from './live.gateway.js';
import { LiveHub } from './live-hub.js';
import { LiveStore } from './live-store.js';
import { LiveService } from './live.service.js';
import { PersistenceWorker } from './persistence.worker.js';

@Module({
  imports: [AuctionsModule, InsightsModule],
  controllers: [LiveController],
  providers: [
    LiveStore,
    LiveHub,
    EventLogService,
    PersistenceWorker,
    LiveService,
    BotService,
    HammerService,
    LiveGateway,
    OrganizationGuard,
  ],
  exports: [LiveService, LiveHub],
})
export class LiveModule {}
