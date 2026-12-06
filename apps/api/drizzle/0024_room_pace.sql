-- The clock a new player gets before the first bid, and the break between players, set per room;
-- null keeps the server's defaults
ALTER TABLE auctions ADD COLUMN open_seconds integer CHECK (open_seconds BETWEEN 5 AND 60);
--> statement-breakpoint
ALTER TABLE auctions ADD COLUMN break_seconds integer CHECK (break_seconds BETWEEN 0 AND 30);
