import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../common/app-error.js';
import { type RateLimitPolicyName, rateLimitPolicies } from './policies.js';
import { RateLimitService } from './rate-limit.service.js';

const RATE_LIMITS = 'dg:rate-limits';
export const RateLimit = (...policies: RateLimitPolicyName[]) => SetMetadata(RATE_LIMITS, policies);

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly limiter: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policies = this.reflector.get<RateLimitPolicyName[] | undefined>(
      RATE_LIMITS,
      context.getHandler(),
    );
    if (!policies?.length) return true;

    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const reply = context.switchToHttp().getResponse<FastifyReply>();

    for (const name of policies) {
      const subject = this.subjectFor(rateLimitPolicies[name].key, request);
      if (subject === null) continue;
      const result = await this.limiter.consume(name, subject);
      if (!result.allowed) {
        void reply.header('retry-after', Math.max(1, Math.ceil(result.retryAfterMs / 1000)));
        throw new AppError('rate_limited', 'Too many attempts. Please wait and try again.');
      }
    }
    return true;
  }

  private subjectFor(key: 'ip' | 'email' | 'user', request: FastifyRequest): string | null {
    if (key === 'ip') return request.ip;
    if (key === 'user') return request.auth?.userId ?? null;
    const body = request.body as { email?: unknown } | undefined;
    return typeof body?.email === 'string' ? body.email.trim().toLowerCase() : null;
  }
}
