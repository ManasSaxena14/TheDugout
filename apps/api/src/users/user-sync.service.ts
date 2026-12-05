import { Injectable } from '@nestjs/common';
import type { CurrentUser } from '@leagueforge/shared';
import { eq, sql } from 'drizzle-orm';
import type { VerifiedIdentity } from '../auth/neon-token.verifier.js';
import { DatabaseService } from '../database/database.service.js';
import { users } from '../database/schema.js';
import { toCurrentUser } from './user.mapper.js';

const SYNC_TTL_MS = 5 * 60_000;
const MAX_CACHED = 10_000;

// Neon Auth owns identities; this keeps the local copy current. Each node remembers whom it
// synced recently, so a busy user costs one write per few minutes rather than one per request.
@Injectable()
export class UserSyncService {
  private readonly recent = new Map<string, { fingerprint: string; at: number }>();

  async sync(identity: VerifiedIdentity): Promise<void> {
    const fingerprint = `${identity.email}|${identity.emailVerified}|${identity.name ?? ''}`;
    const cached = this.recent.get(identity.userId);
    if (cached?.fingerprint === fingerprint && Date.now() - cached.at < SYNC_TTL_MS) return;

    const displayName = (identity.name ?? identity.email.split('@')[0] ?? 'Player').slice(0, 60);
    await this.database.db.transaction(async (tx) => {
      // An address can move between Neon accounts; the newest owner keeps it
      await tx.execute(
        sql`UPDATE users SET email = id::text || '@released.invalid' WHERE email = ${identity.email} AND id <> ${identity.userId}`,
      );
      await tx
        .insert(users)
        .values({
          id: identity.userId,
          email: identity.email,
          displayName,
          emailVerified: identity.emailVerified,
        })
        .onConflictDoUpdate({
          target: users.id,
          set: {
            email: identity.email,
            emailVerified: identity.emailVerified,
            // A name the user set here is kept; the token's name only fills it the first time
            updatedAt: new Date(),
          },
        });
    });

    if (this.recent.size >= MAX_CACHED) this.recent.delete(this.recent.keys().next().value!);
    this.recent.set(identity.userId, { fingerprint, at: Date.now() });
  }

  async getCurrent(userId: string): Promise<CurrentUser> {
    const [user] = await this.database.db.select().from(users).where(eq(users.id, userId));
    return toCurrentUser(user!);
  }

  async rename(userId: string, displayName: string): Promise<CurrentUser> {
    const [user] = await this.database.db
      .update(users)
      .set({ displayName, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning();
    return toCurrentUser(user!);
  }

  constructor(private readonly database: DatabaseService) {}
}
