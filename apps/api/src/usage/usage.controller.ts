import { Controller, Get, Header } from '@nestjs/common';
import type { UsageReport } from '@thedugout/shared';
import { Public } from '../common/decorators.js';
import { UsageService } from './usage.service.js';

// Counts only, across all leagues, so they are safe to show to anyone
@Public()
@Controller('usage')
export class UsageController {
  constructor(private readonly usage: UsageService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  async report(): Promise<{ usage: UsageReport }> {
    return { usage: await this.usage.report() };
  }
}
