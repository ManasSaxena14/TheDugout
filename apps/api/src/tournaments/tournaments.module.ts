import { Module } from '@nestjs/common';
import { AuctionsModule } from '../auctions/auctions.module.js';
import { LiveModule } from '../live/live.module.js';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import { TournamentsController } from './tournaments.controller.js';
import { TournamentsService } from './tournaments.service.js';

// The tournament that follows an auction: the draw, the fixtures and live scoring
@Module({
  imports: [AuctionsModule, LiveModule],
  controllers: [TournamentsController],
  providers: [TournamentsService, OrganizationGuard],
})
export class TournamentsModule {}
