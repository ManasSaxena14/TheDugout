-- A tournament can be run on its own: the host enters the teams and no auction takes place
ALTER TABLE auctions ADD COLUMN kind text NOT NULL DEFAULT 'auction';
ALTER TABLE auctions ADD CONSTRAINT auctions_kind_check CHECK (kind IN ('auction', 'tournament'));
