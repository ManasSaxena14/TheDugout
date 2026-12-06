-- The order teams are shown in: a league's preset lists its best-followed teams first, and teams
-- added by hand follow in the order they were added. Older teams have none and sort by name.
ALTER TABLE franchises ADD COLUMN position integer;
