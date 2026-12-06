import { sql } from 'drizzle-orm';
import type { Executor } from '../database/database.service.js';
import { usageEvents } from '../database/schema.js';

export type UsageKind = (typeof usageEvents.kind.enumValues)[number];

// Notes that a league ran an auction or played a match this month. Counted once per auction or
// match, so ending a match, undoing it and ending it again still counts one.
export async function recordUsage(
  tx: Executor,
  kind: UsageKind,
  subjectId: string,
  organizationId: string,
): Promise<void> {
  await tx
    .insert(usageEvents)
    .values({ kind, subjectId, organizationId, month: sql`date_trunc('month', now())::date` })
    .onConflictDoNothing();
}
