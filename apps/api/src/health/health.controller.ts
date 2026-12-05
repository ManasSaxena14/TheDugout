import { Controller, Get, Header, HttpStatus, Inject, Res } from '@nestjs/common';
import type { LivenessReport, ReadinessReport } from '@leagueforge/shared';
import type { FastifyReply } from 'fastify';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import { Public } from '../common/decorators.js';
import { HealthService } from './health.service.js';

@Public()
@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // Answers as long as the process can serve requests
  @Get('live')
  @Header('Cache-Control', 'no-store')
  live(): LivenessReport {
    return { status: 'ok', node: this.env.NODE_ID, uptimeSeconds: Math.floor(process.uptime()) };
  }

  // Fails while a dependency is down or the node is shutting down, so traffic goes elsewhere
  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready(@Res({ passthrough: true }) reply: FastifyReply): Promise<ReadinessReport> {
    const report = await this.health.checkReadiness();
    void reply.status(report.status === 'ok' ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE);
    return report;
  }
}
