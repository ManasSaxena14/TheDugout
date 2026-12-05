-- Every player has a rating: those added without one are rated by how their base price ranks among
-- the players of their role in the same auction, between 40 and 95
UPDATE players p
SET rating = r.rating
FROM (
  SELECT id,
         ROUND(40 + 55 * COALESCE(PERCENT_RANK() OVER (
           PARTITION BY auction_id, role ORDER BY base_price), 0.5))::int AS rating
  FROM players
) r
WHERE p.id = r.id AND p.rating IS NULL;
