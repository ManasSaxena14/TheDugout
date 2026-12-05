import { Module } from '@nestjs/common';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import { AuctionCache } from './auction-cache.js';
import { AuctionsController } from './auctions.controller.js';
import { PresetsController } from './presets.controller.js';
import { AuctionsService } from './auctions.service.js';
import { PresetsService } from './presets.service.js';
import { ReportsService } from './reports.service.js';
import { RoomsController, TeamClaimsController } from './rooms.controller.js';
import { RoomsService } from './rooms.service.js';
import { TeamSheetsService } from './team-sheets.service.js';

@Module({
  controllers: [AuctionsController, PresetsController, RoomsController, TeamClaimsController],
  providers: [
    AuctionsService,
    AuctionCache,
    PresetsService,
    ReportsService,
    RoomsService,
    TeamSheetsService,
    OrganizationGuard,
  ],
  exports: [AuctionCache, PresetsService],
})
export class AuctionsModule {}
