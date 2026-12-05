import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { GUEST_EMAIL_DOMAIN, type GuestSession, isGuestEmail } from '@leagueforge/shared';
import { jwtVerify, SignJWT } from 'jose';
import { ENV } from '../config/config.module.js';
import type { Env } from '../config/env.js';
import type { VerifiedIdentity } from './neon-token.verifier.js';

export const GUEST_ISSUER = 'leagueforge-guest';
const AUDIENCE = 'leagueforge';
const LIFETIME_SECONDS = 12 * 60 * 60;

// Guest sessions let someone try the product without an account. The API signs them itself with
// a shared secret, separately from Neon's keys, and they carry an address on a reserved domain,
// so a guest can never receive or send mail and nothing ties the session to a person.
@Injectable()
export class GuestTokens {
  private readonly logger = new Logger(GuestTokens.name);
  private readonly secret: Uint8Array | null;

  constructor(@Inject(ENV) env: Env) {
    if (env.GUEST_TOKEN_SECRET) {
      this.secret = new TextEncoder().encode(env.GUEST_TOKEN_SECRET);
    } else if (env.NODE_ENV !== 'production') {
      this.secret = randomBytes(32);
      this.logger.warn(
        'GUEST_TOKEN_SECRET is not set: guest sessions last only as long as this process',
      );
    } else {
      this.secret = null;
    }
  }

  get enabled(): boolean {
    return this.secret !== null;
  }

  async issue(): Promise<GuestSession> {
    if (!this.secret) throw new Error('Guest sessions are not enabled');
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + LIFETIME_SECONDS * 1000);
    const token = await new SignJWT({
      email: `guest-${id.slice(0, 12)}@${GUEST_EMAIL_DOMAIN}`,
      emailVerified: false,
      name: `Guest ${randomInt(1000, 10_000)}`,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(id)
      .setIssuer(GUEST_ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.secret);
    return { token, expiresAt: expiresAt.toISOString() };
  }

  async verify(token: string): Promise<VerifiedIdentity | null> {
    if (!this.secret) return null;
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        algorithms: ['HS256'],
        issuer: GUEST_ISSUER,
        audience: AUDIENCE,
        clockTolerance: 5,
      });
      const email = typeof payload.email === 'string' ? payload.email : '';
      if (!payload.sub || !isGuestEmail(email)) return null;
      return {
        userId: payload.sub.toLowerCase(),
        email,
        emailVerified: false,
        name: typeof payload.name === 'string' ? payload.name : 'Guest',
      };
    } catch {
      return null;
    }
  }
}
