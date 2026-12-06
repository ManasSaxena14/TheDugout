-- Counts of what leagues do, kept apart from their data: one row per auction run or match played,
-- holding only which league, what and in which month. No names, scores or people. It has no
-- row-level security so the totals across leagues can be read, and it is removed with its league.
CREATE TABLE usage_events (
  kind text NOT NULL CHECK (kind IN ('auction_run', 'match_played')),
  subject_id uuid NOT NULL,
  organization_id uuid NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
  month date NOT NULL,
  PRIMARY KEY (kind, subject_id)
);
--> statement-breakpoint
CREATE INDEX usage_events_month_idx ON usage_events (month, organization_id);
