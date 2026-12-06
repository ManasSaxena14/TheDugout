import { asc, sql } from 'drizzle-orm';
import { franchises } from '../database/schema.js';

// Teams in the order the league lists them, best-followed first for a ready-made league, then by
// name for teams from before the order was kept
export const teamOrder = [sql`${franchises.position} asc nulls last`, asc(franchises.name)];
