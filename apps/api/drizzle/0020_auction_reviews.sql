-- The review of a finished auction: every team's report card and the story of the room. Written
-- once, the first time anyone opens the results after the hammer falls on the last lot, so
-- everyone in the league reads the same words.
CREATE TABLE auction_reviews (
  auction_id uuid PRIMARY KEY,
  organization_id uuid NOT NULL,
  review jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (auction_id, organization_id) REFERENCES auctions (id, organization_id) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE auction_reviews ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE auction_reviews FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY auction_reviews_tenant ON auction_reviews
  USING (organization_id = app_org_id()) WITH CHECK (organization_id = app_org_id());
