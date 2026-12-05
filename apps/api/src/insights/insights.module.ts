import { Module } from '@nestjs/common';
import { AuctionsModule } from '../auctions/auctions.module.js';
import { OrganizationGuard } from '../organizations/organization.guard.js';
import { AssistService } from './assist.service.js';
import { CommentaryService } from './commentary.service.js';
import { GroqClient } from './groq.client.js';
import { HintService } from './hint.service.js';
import { AssistController, InsightsController } from './insights.controller.js';
import { ReviewService } from './review.service.js';
import { TidyService } from './tidy.service.js';

// Everything Groq writes: report cards and the story of an auction, sale commentary, owners'
// private notes, tidied player sheets and rooms set up from a sentence
@Module({
  imports: [AuctionsModule],
  controllers: [InsightsController, AssistController],
  providers: [
    GroqClient,
    ReviewService,
    CommentaryService,
    HintService,
    TidyService,
    AssistService,
    OrganizationGuard,
  ],
  exports: [CommentaryService],
})
export class InsightsModule {}
