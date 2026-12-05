import { Controller, HttpCode, Post } from '@nestjs/common';
import type { GuestSession } from '@leagueforge/shared';
import { AppError } from '../common/app-error.js';
import { Public } from '../common/decorators.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { GuestTokens } from './guest-tokens.js';

@Controller('auth')
export class GuestController {
  constructor(private readonly guests: GuestTokens) {}

  // A few per address an hour, so guest accounts cannot be minted in bulk
  @Public()
  @Post('guest')
  @HttpCode(201)
  @RateLimit('guest:ip')
  async create(): Promise<{ session: GuestSession }> {
    if (!this.guests.enabled) throw new AppError('not_found', 'Guest access is not available');
    return { session: await this.guests.issue() };
  }
}
