import { Body, Controller, Get, Patch } from '@nestjs/common';
import { type CurrentUser, updateProfileRequestSchema } from '@leagueforge/shared';
import { Auth } from '../common/decorators.js';
import { parseInput } from '../common/parse.js';
import type { AuthContext } from '../common/request-context.js';
import { UserSyncService } from './user-sync.service.js';

@Controller('me')
export class MeController {
  constructor(private readonly users: UserSyncService) {}

  @Get()
  async me(@Auth() auth: AuthContext): Promise<{ user: CurrentUser }> {
    return { user: await this.users.getCurrent(auth.userId) };
  }

  @Patch()
  async rename(@Auth() auth: AuthContext, @Body() body: unknown): Promise<{ user: CurrentUser }> {
    const { displayName } = parseInput(updateProfileRequestSchema, body);
    return { user: await this.users.rename(auth.userId, displayName) };
  }
}
