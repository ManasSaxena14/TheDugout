-- A tournament played by the teams an auction built: planned with the auction, drawn when it
-- ends, then scored live by the host one event at a time
CREATE TABLE tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  auction_id uuid NOT NULL UNIQUE,
  format text NOT NULL CHECK (format IN ('league', 'knockout', 'league_knockout')),
  plan jsonb NOT NULL,
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'scheduled', 'live', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, organization_id),
  FOREIGN KEY (auction_id, organization_id) REFERENCES auctions (id, organization_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  tournament_id uuid NOT NULL,
  number integer NOT NULL,
  stage text NOT NULL CHECK (stage IN ('league', 'playoff')),
  round integer NOT NULL,
  round_label text NOT NULL,
  home_franchise_id uuid REFERENCES franchises (id) ON DELETE SET NULL,
  away_franchise_id uuid REFERENCES franchises (id) ON DELETE SET NULL,
  home_source jsonb,
  away_source jsonb,
  scheduled_at timestamptz,
  venue text,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'live', 'completed', 'abandoned')),
  result jsonb,
  seq integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, number),
  UNIQUE (id, organization_id),
  FOREIGN KEY (tournament_id, organization_id) REFERENCES tournaments (id, organization_id) ON DELETE CASCADE
);
--> statement-breakpoint
-- Append-only: the score is always worked out from these, so undo is one more event and a
-- client id makes a retried write count once
CREATE TABLE match_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  organization_id uuid NOT NULL,
  match_id uuid NOT NULL,
  seq integer NOT NULL,
  client_id uuid NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  recorded_by uuid REFERENCES users (id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq),
  UNIQUE (match_id, client_id),
  FOREIGN KEY (match_id, organization_id) REFERENCES matches (id, organization_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX matches_tournament_idx ON matches (tournament_id, number);
--> statement-breakpoint
ALTER TABLE tournaments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE tournaments FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tournaments_tenant ON tournaments
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
ALTER TABLE matches ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE matches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY matches_tenant ON matches
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
--> statement-breakpoint
ALTER TABLE match_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE match_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY match_events_tenant ON match_events
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
