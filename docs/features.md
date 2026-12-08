# Features

A complete list of what The Dugout does today. How each part works is in
[architecture.md](architecture.md).

## Setting up a league

- Leagues (organisations) with five roles: owner, organiser, auctioneer, team owner and viewer;
  email invitations, role changes, removal, leaving and ownership transfer
- Room links: every auction has a random join code. Whoever opens `/join/<code>` picks a name and an
  open team, as a guest if they have no account, and can switch or leave until the bidding starts
- Start from a ready-made league or from scratch: purse, squad limits, overseas cap, bid increment
  bands, currency (INR in crores and lakhs, EUR, GBP, USD, AUD in millions and thousands) and sport
- Three sizes per ready-made league: a mega auction of the whole pool, an 11-player mini from 135 and a
  5-player sprint from 60. Smaller pools are drawn at random but keep the league's mix of roles and
  its stars, so every team can still build a whole side. In football every size buys a manager
  on top of the squad (11 players and a coach in the mini), and each pool holds a coach for every
  team and two more
- Idempotent CSV import: re-importing changes nothing, edited rows update in place, bad rows are
  reported by line number. An optional AI step tidies a messy pasted sheet into clean rows
- Describe a room in a sentence ("8 teams, ₹100 Cr purse, 18 players each, 15 second clock") and the
  form fills itself; optional, with a rule-based fallback
- A real running order in every sport: two marquee sets of the best-rated players, then sets of each
  kind of player in turn, strongest first. Sets named in an organiser's own list keep their order

## The live room

- Open ascending bids with a soft close, or sealed bids that can be revised until the clock ends
- Team owners bid from phones with a pinned bid bar and 44 px targets; keyboard bidding on desktop
- A bid shows as pending until the server confirms it; every refusal says exactly why
- Every bid leaves enough purse to complete the minimum squad at the lowest base price left; the
  bid button says when a team is held back by that, a full squad or its overseas places
- Auto-bid: a private ceiling per team, answered one step at a time by the server
- Bots take teams nobody claimed and bid from player value, purse left and slots to fill
- Players come up on their own after the sale moment has played on every screen, then the break
- Auctioneer controls: next, sold, unsold, pause, resume, undo, end
- Room settings mid-auction: pace presets (quick, standard, relaxed) or the first-bid time, time per
  bid and break one by one, hiding the upcoming list, and the unsold round on or off. A player
  already under the hammer keeps their time
- Bidding pauses if every auctioneer screen goes quiet, and for a bounded time if a team owner drops
- An All players list by set, a per-team panel with purse and squad by role, squad advice for the
  team's sport, and a running wire of the room's stories
- A voice auctioneer using the browser's own speech, and a sale moment with sound
- A projector view sized to be read across a hall, with no controls
- Screen readers hear price changes through a polite live region and outbid alerts assertively

## After the auction

- Team sheets in each sport's shape: a cricket batting order, a football formation from twelve with
  a manager, a kabaddi seven from five line-ups, a basketball starting five; best side in one click
- Owners confirm their side; bot teams confirm their own. A Line-ups page ranks every side out of 100
- An AI review rates each squad with strengths and gaps, with a rule-based fallback
- Results dashboard: purse used, biggest buys, squads by role, unsold list; CSV export with formula
  injection blocked; print to PDF
- Share cards sized for a phone (1080 × 1350) for the auction, any squad, the points table and a
  finished match, drawn on a canvas in the browser and sent through the system share sheet

## Tournaments and scoring

- Follow an auction with a tournament, or run a tournament on its own: enter the teams (or play
  every team of a ready-made league), pick a format, and the fixtures are drawn at once
- League (once or home and away), knockout, or league then a top-two or top-four playoff
- Ball-by-ball cricket scoring with extras, wickets, strike rotation, overs and undo
- Raid-by-raid kabaddi scoring with bonus points, tackles, super tackles, do-or-die raids and all-outs
- Football scoring with goals, own goals, penalties, cards, half time and penalty shootouts
- Basketball and wrestling record the winner of each match
- Points tables by each sport's rules: net run rate for cricket, the close-defeat point for kabaddi,
  goal difference for football
- A result that contradicts the score recorded during the match is refused
- Scorers name players from the squad, or by hand for sides without one, with names already used in
  the match offered again
- Everyone following the tournament sees scores change live

## Sports

| Sport      | Positions                                                         | Player card                                                                             |
| ---------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Cricket    | Batter, wicket-keeper, all-rounder, bowler (pace or spin)         | Career figures from ball-by-ball data, rating within profile, batting and bowling style |
| Football   | Goalkeeper, defender, midfielder, forward, manager                | Appearances, goals, caps, Ballon d'Or wins, preferred foot                              |
| Kabaddi    | Raider, defender, all-rounder                                     | Raid and tackle points, Super 10s, High 5s                                              |
| Basketball | Point guard, shooting guard, small forward, power forward, center | Points, rebounds and assists per game, titles and awards                                |
| Wrestling  | Powerhouse, high-flyer, technician, brawler                       | Nickname, finishing move, years active                                                  |

Adding a sport is a list of positions, a stats card and its scoring rules; the auction engine,
formats, recovery and reports are shared.

## Accounts and access

- Sign-up, sign-in, Google sign-in and password reset with six-digit email codes (Neon Auth)
- One-click guest sessions for trying the product, limited per address
- Sign out everywhere; only verified addresses can accept invitations
- A public landing page with a looping demo lot; anything that changes data asks the visitor to
  sign in or continue as a guest, then carries on where they were

## Platform

- Every list paginates by key, every edit is version-checked, and every write is validated
- Rate limits shared across nodes; a transactional email outbox with retries and backoff
- Audit log of membership and role changes; usage counts without personal data
- Dark, high-contrast interface built for a live event, with motion that respects reduced-motion
  settings and pauses when off screen
