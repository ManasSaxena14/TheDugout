# The Dugout

Real-time multi-sport auction, tournament and live scoring platform, built with TypeScript, React,
NestJS, PostgreSQL and Redis. Run a player auction, then let the teams it builds play a league or
knockout that the host scores live, or run the tournament on its own with teams entered by hand. Bidding and scoring are event-sourced and pushed to every screen
over WebSockets.

> **Demo project.** Every auction and tournament in The Dugout is for demonstration only. The
> ready-made leagues use real player names, linked Wikimedia Commons photos and league-style
> presets purely for illustration; the project is not affiliated with or endorsed by any player,
> team, league or board, and it is not a commercial product.

[![CI](https://github.com/ManasSaxena14/TheDugout/actions/workflows/ci.yml/badge.svg)](https://github.com/ManasSaxena14/TheDugout/actions/workflows/ci.yml)

## Features

**Accounts**

- Sign-up, sign-in, Google sign-in and password reset through Neon Auth, with six-digit email codes
- The API verifies Neon's short-lived Ed25519 JWTs against its published keys; no session state is
  shared between the identity provider and the API
- Users are provisioned on their first request and kept in step with changes made in Neon
- Signing out everywhere revokes every session at once
- Guest access: one click gives a 12-hour session the API signs itself, with an address on a
  reserved domain that can never receive mail. Guests can run auctions and share room links but
  cannot send email invitations, and each address can start only a few guest sessions an hour
- A public landing page shows the featured auctions; anything that would change something asks
  the visitor to sign in, create an account or continue as a guest, then carries on where they were
- Only verified email addresses can accept invitations

**Organisations**

- Organisations with five roles: owner, organiser, auctioneer, team owner and viewer
- Email invitations, role changes, removal, leaving and ownership transfer
- Room links: every auction has a random join code. Whoever opens `/join/<code>` picks a name and
  an open team and joins the league as a team owner, as a guest if they have no account. Members
  can take, switch or leave a team until the bidding starts; a row-level policy lets the code read
  only its own auction
- Tenant isolation enforced in the API and again by PostgreSQL row-level security
- Audit log of membership and role changes

**Any sport**

- Every auction names its sport. Cricket (batters, wicket-keepers, all-rounders, bowlers), football
  (goalkeepers, defenders, midfielders, forwards and head coaches), kabaddi (raiders, defenders,
  all-rounders), basketball (point guards, shooting guards, small forwards, power forwards and
  centers) and, for fun, wrestling (powerhouses, high-flyers, technicians and brawlers) are built in; a player's position must belong to the auction's sport, and CSV imports
  accept the usual short forms such as GK, DF, MF, FW, PG, SF and C
- Purses and bids are counted in the auction's currency: rupees in crores and lakhs, or euros,
  pounds, US and Australian dollars in millions and thousands. Everything on screen, from the bid button to the reports, follows it
- The auction engine, rules, formats, auto-bid, recovery and reports are the same for every sport;
  adding one is a list of positions and a stats card
- A kabaddi player's card shows matches, points, points per match, raid points and Super 10s for
  raiders, and tackle points, High 5s and super tackles for defenders
- A football player's card shows league appearances and goals, international caps and goals,
  Ballon d'Or wins and preferred foot, from public records
- A basketball player's card shows points, rebounds and assists per game where the record has them,
  and championships, MVP awards and All-Star selections
- A wrestler's card shows their nickname, finishing move and years in the ring

**Team sheets**

- After buying, each team sets its side: a cricket batting order (drag a player, or use the arrows),
  a football formation from twelve, from 4-3-3 to 5-4-1, with a player in each position on a
  pitch and a head coach, a kabaddi seven on the mat, from five line-ups such as four defenders,
  an all-rounder and two raiders, or a basketball starting five on a half court (classic, small
  ball, twin towers or three guards), with the rest of the squad on the bench. The best eleven for a formation is placed in one click
- Head coaches are a football position of their own, bought in the auction like players
- Sheets are saved for the whole league to see; only the team's owner and the organisers can change
  one, and only with players the team owns
- In the live room, a panel lists every team with its purse and its squad so far, by role

**Auction setup**

- Auctions with configurable purse, squad limits, overseas cap and bid increment bands
- Franchises with colours, logos and an assigned team owner; players with roles, sets and base prices
- Presets that create a full auction (teams, purses and player pool) in one transaction
- Idempotent CSV import: re-importing a file changes nothing, edited rows are updated in place,
  bad rows are reported by line number
- Double-entry purse ledger with holds, releases and settlements; PostgreSQL rejects any transaction
  whose legs do not sum to zero or that would overdraw a purse, and ledger rows can only be appended
- Property tests (fast-check) throw random operation and bid sequences at the ledger and the live
  rules to prove the books always balance and no purse, squad or overseas limit can be exceeded
- Optimistic concurrency on auction edits, row locks that serialise structural writes, keyset
  pagination over the pool, and a Redis cache-aside overview with generation-based invalidation

**Live auction**

- Every bid is judged by one Redis Lua script: price, increment, purse, squad and overseas limits are
  checked and applied atomically, so simultaneous bids are strictly ordered and exactly one wins
- Server-owned clock: lots close on Redis time with a soft close that extends the clock after each
  bid; any API node can bring the hammer down, and only one ever does
- Idempotent bids: a retried request is answered from its first result, never applied twice
- Socket.IO room with sequence-numbered events, bid deltas and snapshot resync on any gap, clock
  offset estimation, and connection state shown to every bidder
- Sales settle into PostgreSQL once, with a balanced ledger entry; a running auction is rebuilt from
  PostgreSQL if Redis loses its state
- Players come up one after another on their own: the next lot opens once the sold or unsold
  moment has played out on every screen (`LIVE_SALE_MS`, 3.8 seconds), so nobody bids while the
  room is still watching the last sale, then after the room's break. It is scheduled in a Redis
  sorted set and claimed by exactly one node. The auctioneer can pause, bring a player up, or undo,
  which holds the flow until they resume
- Room settings mid-auction: the auctioneer can change the pace (Quick, Standard or Relaxed, or the
  time for the first bid, the time per bid and the break between players one by one), hide the
  player list, and turn the unsold round on or off while the auction runs. Changes reach every
  screen at once and are kept on the auction; a player already under the hammer keeps the time left
- Only teams with owners take part once two or more are taken; with fewer, every team plays and the
  auctioneer calls the bids. The Lua bid script refuses any team outside the room
- A real auction's running order in every sport: two marquee sets of the best-rated players, then
  sets of each kind of player in turn (for cricket: batters, fast bowlers, wicket-keepers, spinners,
  all-rounders, then batters again), strongest first within each set. Sets an organiser names in
  their own player list keep the order given
- Unsold players come back once, in a final round, by default. The auction closes itself when every
  squad is full or nobody is left to call, and the auctioneer can end it at any point
- Mega squads are a full playing side plus a bench: in cricket and football every team buys at
  least 20 players and at most 25, with a range that suits each other sport. On the team sheet
  only players in the playing side can be captain or vice-captain
- When the auction ends, each owner picks their playing side, formation and captain and presses
  Confirm side; bot teams lock in their natural side on their own. A Line-ups page then shows
  every team's side next to the others with each team's score out of 100, best rated first,
  refreshing as sides come in
- Ready-made leagues list their teams by following, best-known first (Mumbai Indians first in the
  IPL), and that order holds on every page
- Opening your own team in the room shows squad advice for its sport, such as too few proper
  bowlers, no left-hander or anchor in a cricket side, or no left-footed player in a football one
- An All players list in the room shows the whole pool set by set, who is still to come by role, and
  who went where for how much, so teams can plan ahead
- Auctioneer controls for next lot, sold, unsold, pause, hold, resume and end; team owners bid from
  phones with a pinned bid bar, keyboard bidding on desktop, and a 3D sale moment with sound
- A voice auctioneer, using the browser's own speech, calls each lot, every new price with the team
  that bid it, and the hammer. A new price cuts off the last one, so it never falls behind
- A broadcast-style room: teams with their owners and purses, the player under the hammer, the
  price and clock, the bid trail, the next players, and a live wire of the room's stories (the
  latest sale, the record buy, big names left unsold, the biggest spender)

**When connections fail**

- Every screen checks in every 2 seconds. A reply that does not come within 3.5 seconds marks the
  link as quiet and turns bidding off on that screen; a link silent for 8 seconds is replaced and
  the room is fetched again. Nothing is queued while offline
- Each bid names the player it is for, so one that arrives after the hammer can never land on the
  next lot, and carries the exact price the bidder saw, so it is never charged at a higher one
- If every auctioneer's screen goes quiet for 6 seconds, live bidding pauses and the next player
  waits; both carry on, with time back on the clock, as soon as one returns, or after two minutes
- Coming back to the tab or the network checks the link at once instead of at the next beat, and
  the clock offset is re-estimated from the fastest of the recent round trips

**Durability and recovery**

- Every event (lot opened, bid, sale, unsold, pause, resume, end, undo) is appended to a Redis stream
  and copied into an append-only PostgreSQL event log by a worker. Consumer groups give each entry to
  one node, unacknowledged entries are claimed again after a pause, and an entry that keeps failing
  moves to a dead-letter stream instead of blocking the rest
- Persistence is idempotent: the log is unique on (auction, sequence number), and a sale or an undo
  only takes effect while the player is in the right state, so replays never charge a purse twice
- A pure replay function rebuilds an auction's state from its events, starting from the latest saved
  snapshot. After Redis loses everything, the room is rebuilt from PostgreSQL, comes back paused with
  its price and leader intact, and waits for the auctioneer to confirm
- The auctioneer can undo the latest sale or unsold call while nothing has happened since
- A reconcile check compares the live room, the replayed log and the ledger, and reports any drift

**Formats, auto-bid and reports**

- Two bidding formats behind one strategy interface: open ascending bids, where each bid adds time
  to the clock, and sealed bids, where each team puts in one hidden bid it can revise until the
  clock runs out. The highest sealed bid wins at its own price, and the earlier of two equal bids
  wins. The room sees how many teams have bid, never the amounts
- Sealed bids are events like any other: they survive a total loss of Redis and are rebuilt by the
  same replay that restores open lots
- Auto-bid (proxy bidding): a team sets a ceiling for the open lot and the server answers each rival
  bid one step at a time, up to it, through the same atomic script as a human bid. Two ceilings
  settle one step above the lower, as they would in a live room. Only the team sees its ceiling, and
  closing the lot clears every ceiling
- Bots: when the auction starts, the host can hand any team nobody took to a bot. Bots bid from the
  server through the same atomic script as people, after a short think, and value each player from
  their rating, the purse left and the slots still to fill, keeping enough back to finish the squad.
  The host cannot bid for a bot's team
- A projector view for a big screen: the player, price, clock and every team's purse, sized to be
  read across a hall, with no controls
- A results dashboard for organisers: purse used by each team, the biggest buys, squads by role and
  the unsold list. It updates while the auction runs, exports to a spreadsheet (CSV, with formula
  injection blocked) and prints to PDF
- End-to-end tests run a complete auction from setup to the final report

**Sharing with the league**

- Share cards: the auction's results, any team's squad, the points table and a finished match each
  become a picture sized for a phone (1080 by 1350), drawn in the browser on a canvas with no
  server or extra dependency. On a phone, Share picture opens the system sheet so the card goes
  straight into a WhatsApp group; on a computer it downloads, and a WhatsApp button sends the link
  with a line of text
- Each card says where it came from and that The Dugout is a demo project

**Home and creating auctions**

- Signing in lands on featured auctions, each a ready-made league with its teams, size and a one-click
  start, followed by announced leagues marked coming soon and the leagues you belong to
- A Create auction button in the top bar opens one page: pick a ready-made starting point or start from
  scratch, name it, and choose a league, or create one on the spot
- Featured status, order and coming-soon entries are plain data in a preset's `preset.json` and an
  `upcoming.json`, so adding a league needs no code
- Tournament only: for any sport, skip the auction, enter the teams (or play every team of a
  ready-made league) and pick a format. The fixtures are drawn the moment it is created, and the
  scorer names players by hand as the match goes, with names already used offered again

**Ratings and statistics**

- Players can carry career statistics, a bowling style (pace or spin) and a rating out of 100 within
  their own profile: batters, wicket-keepers, all-rounders, fast bowlers and spinners are each
  ranked against their own kind, and auction sets follow those profiles, best rated first
- Statistics are counted from ball-by-ball records, super overs excluded, and shown on the live lot
  card and in the player list; ratings combine volume, average, strike rate or economy and career
  length, with small samples pulled toward the middle
- Each player also shows a type: batting hand and bowling type as recorded in public profiles, and a
  playing style worked out from the figures (aggressive, balanced or anchor for batters; wicket-taker,
  economical or balanced for bowlers)
- A preset supplies them in a `stats.json` beside its player list. Match data from
  [Cricsheet](https://cricsheet.org), used under its open data licence

**Running several nodes**

- Any number of API nodes run behind Nginx with no shared memory between them: auction state lives
  in Redis and PostgreSQL, so any node can serve any request for any auction
- Room broadcasts travel over a Redis stream through the Socket.IO Redis Streams adapter, so a bid
  accepted on one node reaches viewers connected to every other
- The live channel is WebSocket-only, which keeps each connection on one node for its life and needs
  no sticky sessions; Nginx balances by least connections, since live sockets are long-lived
- The hammer and the event writer run on every node; the atomic close script and the consumer group
  make sure each lot is closed once and each event written once, so losing a node loses no work
- Graceful shutdown: on `SIGTERM` a node fails its readiness check, waits for the load balancer,
  closes its live connections so clients reconnect elsewhere (with random jitter to spread the
  load), refuses new ones, finishes in-flight requests, flushes pending events, then exits. A hard
  deadline ends the process if anything hangs
- Every response names the node that served it (`X-Served-By`), and every log line carries it
- Tested with two nodes in one test run (a bid crossing nodes; a node shutting down mid-lot while
  the other closes the lot and persists every event), and in CI with three nodes behind a real
  Nginx, one of which is stopped under load

**Platform**

- Rate limiting with a Redis token bucket shared by all API instances
- Transactional email outbox with retries, backoff and safe concurrent workers
- Same-origin checks on every state-changing request, plus strict security headers
- Consistent JSON errors carrying a request ID that matches the server logs
- Usage counts: auctions run and matches played each month, and how many leagues come back in a
  later month, at `GET /api/usage` and on the status page. They are kept in a table of their own
  that holds only which league, what and which month, never names, scores or people, and that is
  deleted with its league

**Interface**

- Dark, high-contrast design built for a live event, with a 3D cricket ball rendered in Three.js
- GSAP headline and ticker motion, sliding tabs, pointer-lit cards and staggered lists
- The home page plays a lot under the hammer with real top-rated players from the featured auction:
  bids roll the price, the clock drains between them, and the hammer falls, on a loop that pauses
  off screen
- Heavy pieces load on demand, pause when off-screen and respect reduced-motion settings

## Tech stack

| Layer    | Technology                                                                     |
| -------- | ------------------------------------------------------------------------------ |
| Web      | React 19, React Router, TanStack Query, Tailwind CSS, Radix UI, GSAP, Three.js |
| API      | NestJS on Fastify, Zod, Pino, jose                                             |
| Data     | PostgreSQL with Drizzle and row-level security, Redis                          |
| Identity | Neon Auth (Better Auth), Ed25519 JWTs                                          |
| Quality  | TypeScript, ESLint, Prettier, Vitest                                           |
| Scale    | Nginx, Socket.IO Redis Streams adapter                                         |
| Observe  | Prometheus metrics (prom-client), Grafana dashboard, alert rules, k6           |
| Delivery | GitHub Actions                                                                 |

## Measured results

Measured on 3 December 2026 on one laptop (Apple M3, 8 cores, 8 GB) running everything at once:
the API, PostgreSQL 15, Redis 8 and the load generator. These are local results; the free hosted
services are never load tested. Raw output is written to `load-results/`.

**Bids** (`npm run load:bids -- --clients 100 --lots 5 --seconds 6`): 100 live connections, 8
teams, everyone bidding as fast as the per-connection limit allows.

| Setup                    | Bid attempts | Accepted/s | Bid answered p50 / p95 / p99 | Bid reaches all screens p50 / p95 / p99 | Record correct |
| ------------------------ | -----------: | ---------: | ---------------------------- | --------------------------------------- | -------------- |
| One node                 |       13,758 |        192 | 1.7 / 20 / 84 ms             | 2.6 / 7.7 / 16 ms                       | Yes            |
| Three nodes behind Nginx |       12,521 |        131 | 3.4 / 112 / 261 ms           | 4.1 / 24 / 61 ms                        | Yes            |

"Record correct" is checked after each run from PostgreSQL: every sequence number once and in
order, bids within a lot strictly rising, and every sale to the last accepted bid at its price.
Most rejected attempts are `stale_amount`: two teams bid the same step and the script lets exactly
one through, which is the point.

**Reads** (`npm run load:http -- --rate 800`, k6): the live snapshot, auction detail and player list
in a 60/25/15 mix, ramping to the target rate.

| Setup                    | Target rate | Snapshot p95 / p99 | Failed | Objectives |
| ------------------------ | ----------: | ------------------ | -----: | ---------- |
| One node, before tuning  |       800/s | 907 ms / 1.2 s     |     0% | Missed     |
| One node                 |       800/s | 2.4 ms / 42 ms     |     0% | Met        |
| One node                 |     1,500/s | 204 ms / 917 ms    |     0% | Missed     |
| Three nodes behind Nginx |     1,500/s | 614 ms / 1.2 s     |     0% | Missed     |

What the numbers showed, and what changed because of them:

- The first read run saturated at about 550 requests a second. Every snapshot opened a database
  transaction to count the players left, and every request another to check membership. The count
  now lives in Redis, kept exact by the same scripts that close and undo lots, and each node reuses
  a membership for three seconds. The same load then ran at 2.4 ms p95.
- One node now holds the read objectives to about 1,000 requests a second on this machine.
- Three nodes on one laptop are slower than one: they share the same 8 cores with the database,
  Redis, Nginx and the load generator, and a bid takes an extra hop through the Redis stream to
  reach screens on other nodes. More nodes add capacity only on more machines. On one machine they
  add availability: stopping a node mid-lot loses nothing (see the cluster job in CI).

**Objectives** used for the alerts: 99% of bids judged within 50 ms, fewer than 1% of API requests
failing, and the event backlog between Redis and PostgreSQL under 500 events.

## Operations

- **Metrics:** `GET /api/metrics` in Prometheus format, with bid latency by format and outcome,
  request latency by route template, live connections, lots closed, events persisted and dead
  lettered, and the event backlog. Labels are bounded sets, never IDs. In production it needs
  `METRICS_TOKEN` as a bearer token, and is off without one
- **Dashboard and alerts:** `deploy/grafana/dugout-dashboard.json` imports into Grafana (Grafana
  Cloud Free works); `deploy/prometheus/alerts.yml` has the alert rules, each with what to check first
- **Logs:** JSON from Pino, each line with the node and request ID; the same ID is returned in the
  `X-Request-ID` header and in every error body
- **Failure drills,** each an automated test: Redis losing everything mid-lot (the room rebuilds from
  PostgreSQL and waits for the auctioneer), a node crashing after reading an event but before
  writing it (another node picks it up), an event that keeps failing (dead-lettered, the rest carry
  on), and a node shutting down mid-lot (its connections move, another node closes the lot)
- **Checking an auction:** `GET …/live/reconcile` compares the live room, the replayed log and the
  ledger and lists any difference

## Deployment

`render.yaml` deploys the whole app as one free Render web service: the API serves the built web
app from the same origin, so there is no cross-origin setup and the live socket shares the page's
address. PostgreSQL runs on Neon and Redis on Redis Cloud, both free. To deploy:

1. Create a Neon project with Auth enabled, and a Redis Cloud database with eviction set to
   `noeviction` (streams must never be evicted).
2. In Render, create a Blueprint from this repository.
3. Enter `DATABASE_URL`, `REDIS_URL`, `NEON_AUTH_URL` (and the same as `VITE_NEON_AUTH_URL`),
   `APP_ORIGIN` (the Render URL), and `SMTP_URL` and `EMAIL_FROM` for a free SMTP provider.

The free service runs one node and sleeps after 15 idle minutes. Waking it is kept as short as
possible:

- The API ships as one bundled file with a compile cache written at build time, so it answers about
  0.35 seconds after the process starts, against 0.95 seconds for the unbundled build (measured
  locally, from process start to the first answered request)
- The list of ready-made auctions, which the first page asks for, is read in the background as
  soon as the server answers, so the first visitor does not wait for it
- The first database connection opens while the server starts, and may take up to 10 seconds, the
  time a suspended free database needs to wake, so the first request does not fail
- The web app repeats a read through the few seconds a waking or redeploying server answers 502 to
  504, and never repeats a write
- While a waking server makes the page wait, a notice says so after a second, rather than leaving
  a page that looks broken
- `.github/workflows/keep-warm.yml` pings the service every 5 minutes once the `DUGOUT_URL`
  repository variable is set (Settings, Secrets and variables, Actions, Variables), so it does not
  sleep; one always-on service fits the free hours. GitHub can run a scheduled job late, so for a
  second safety net point a free uptime monitor such as UptimeRobot at `/api/health/live` every 5
  minutes.
  The ping and Render's health check use the liveness endpoint, which leaves the database free to
  sleep between real visits
- A running auction is rebuilt from PostgreSQL on its first request after a restart

Keeping the free deployment safe:

- **Backups:** `.github/workflows/backup.yml` dumps the database every night, restores the copy into
  a fresh PostgreSQL on the runner and checks it, then keeps it for 30 days as a workflow artifact,
  encrypted with AES-256, since artifacts on a public repository can be downloaded by anyone signed
  in to GitHub. It needs the `BACKUP_DATABASE_URL` and `BACKUP_PASSPHRASE` secrets. The app's own
  role cannot read past row-level security, so the URL is for a role that can: on Neon, the owner
  role the project was created with. Set the `PG_MAJOR` variable if the server is not PostgreSQL 17.
  To restore a copy:

  ```bash
  gh run download --name dugout-<time> && gpg --decrypt dugout-<time>.dump.gpg > dugout.dump
  pg_restore --no-owner --no-acl --dbname="$TARGET_DATABASE_URL" dugout.dump
  ```

- **Uptime:** `.github/workflows/uptime.yml` checks readiness, which covers the database and Redis,
  every hour. When the site is down it opens an issue labelled `outage`, which GitHub emails to the
  repository's watchers, adds a comment each hour it stays down, and closes it once the site is
  back. It runs hourly rather than every few minutes so it does not keep the free database awake

## Demo

With the local stack running and an account created in the web app:

```bash
npm run demo
```

It creates an auction from the first preset in your league, prints links to the room, the projector
and the results, and runs it: an auctioneer opens each lot and one bidder per team bids with its own
budget and temper, through the same live channel and rules as a browser. `--lots 20`,
`--format sealed` and `--email` change the run.

## Getting started

### Requirements

- Node.js 22.13 or later
- PostgreSQL 15 or later
- Redis 7 or later

On macOS with Homebrew:

```bash
brew install node postgresql@15 redis
brew services start postgresql@15
brew services start redis
```

### Database

Row-level security does not apply to superusers, so create a dedicated role for the app:

```bash
psql -d postgres -c "CREATE ROLE dugout LOGIN PASSWORD 'choose-a-password'"
createdb --owner=dugout dugout
```

### Setup

```bash
npm ci
cp .env.example .env
```

In `.env`, set `DATABASE_URL` to use the `dugout` role. Then choose how people sign in.

### Sign-in with Neon Auth

1. Create a free project at [neon.com](https://neon.com) and open **Auth** in the console.
2. Enable Neon Auth, then turn on **Email OTP** so sign-up and password reset use six-digit codes.
   Google sign-in works with Neon's shared credentials in development.
3. Add `http://localhost:5173` (and your production origin later) to the trusted domains.
4. Copy the Auth URL into both `NEON_AUTH_URL` and `VITE_NEON_AUTH_URL`.

### Sign-in offline

Without a Neon project, a local stand-in serves the same endpoints and signs tokens the same way.
Keep the default `http://localhost:4400/neondb/auth` in both variables and run, in its own terminal:

```bash
npm run dev:auth
```

One-time codes are printed in that terminal instead of being emailed.

### Run

```bash
npm run db:migrate
npm run dev
```

The web app runs at http://localhost:5173 and the API at http://127.0.0.1:4000. In development,
emails are printed to the API log, so invitation links can be followed from there.

### Browser tests

Playwright drives the built app in Chromium: a host starting a draft room while a second browser
joins by the room link and bids, a cricket match scored ball by ball from the scorer's pad through
to the points table and its net run rate, the demo notice, an accessibility scan with axe (any
serious or critical WCAG 2.2 AA problem fails the run), and twelve pages on a phone screen checked
for sideways scrolling. They start the API and the offline sign-in stand-in themselves, and run in
CI on every push, keeping the report and traces of a failed run.

```bash
npx playwright install chromium
VITE_NEON_AUTH_URL=http://localhost:4400/neondb/auth npm run build
npm run test:e2e
```

### Run as a cluster

With [Nginx](https://nginx.org) installed, this builds everything and runs three API nodes on ports
4001 to 4003 behind Nginx on http://localhost:8080, which also serves the built web app:

```bash
npm run build
npm run cluster
```

`npm run cluster -- --nodes 5 --port 9000` changes the shape. The script prints each node's process
ID; stop one with `kill -TERM <pid>` during a live lot and the room carries on from another node.
`npm run cluster:smoke` checks a running cluster: traffic reaches every node, the live channel
upgrades through the proxy, and stopping a node fails no request. The Nginx configuration is in
`deploy/nginx/nginx.conf.template`. Set `APP_ORIGIN` in `.env` to the Nginx address before signing
in, so the sign-in provider accepts it.

## Configuration

| Variable                                         | Required   | Default                   | Description                                                                                          |
| ------------------------------------------------ | ---------- | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                   | Yes        |                           | PostgreSQL connection string                                                                         |
| `REDIS_URL`                                      | Yes        |                           | `redis://` or `rediss://` URL                                                                        |
| `NEON_AUTH_URL`                                  | Yes        |                           | Neon Auth URL; issues the API's tokens                                                               |
| `VITE_NEON_AUTH_URL`                             | Web        |                           | The same URL, read by the web app                                                                    |
| `APP_ORIGIN`                                     | No         | `http://localhost:5173`   | Origin of the web app                                                                                |
| `EMAIL_TRANSPORT`                                | No         | `log`                     | `log` or `smtp` (`smtp` in production)                                                               |
| `SMTP_URL`                                       | With smtp  |                           | `smtp://` or `smtps://` URL                                                                          |
| `EMAIL_FROM`                                     | No         | `The Dugout <no-reply@…>` | Sender address                                                                                       |
| `REDIS_KEY_PREFIX`                               | No         | `dg:`                     | Namespace for keys on a shared Redis                                                                 |
| `TRUST_PROXY`                                    | No         | `false`                   | Read client IPs from `X-Forwarded-For`                                                               |
| `HOST` / `PORT`                                  | No         | `127.0.0.1` / `4000`      | API address                                                                                          |
| `LOG_LEVEL`                                      | No         | `info`                    | Pino log level                                                                                       |
| `DEPENDENCY_TIMEOUT_MS`                          | No         | `2000`                    | Limit for database and Redis calls                                                                   |
| `LIVE_OPEN_MS` / `LIVE_EXTEND_MS`                | No         | `15000` / `10000`         | Lot clock, and time left after a bid                                                                 |
| `LIVE_AUTO_NEXT`                                 | No         | `true`                    | Whether the next player comes up on their own after a hammer; `false` leaves it to the auctioneer    |
| `LIVE_NEXT_MS`                                   | No         | `0`                       | Pause after a hammer before the next player comes up on their own                                    |
| `LIVE_WORKER_INTERVAL_MS` / `LIVE_RETRY_IDLE_MS` | No         | `100` / `3000`            | How often the event writer polls, and the wait before retrying an event                              |
| `LIVE_MAX_DELIVERIES` / `LIVE_SNAPSHOT_EVERY`    | No         | `5` / `50`                | Attempts before an event is set aside, and events between snapshots                                  |
| `NODE_ID`                                        | No         | host name and PID         | Names the node in logs and the `X-Served-By` header                                                  |
| `METRICS_TOKEN`                                  | No         |                           | Bearer token for `/api/metrics`; without it, metrics are off in production                           |
| `GUEST_TOKEN_SECRET`                             | Production |                           | Signs guest sessions (32+ characters, shared by every node); guests are off without it in production |
| `WEB_DIST`                                       | No         |                           | Built web app to serve from the API's origin (single-service deployment)                             |
| `SHUTDOWN_DRAIN_MS` / `SHUTDOWN_TIMEOUT_MS`      | No         | `1000` / `15000`          | Pause for the load balancer on shutdown, and the hard limit                                          |

The API refuses to start if the configuration is invalid or unsafe for production.

## API

| Area          | Endpoints                                                                                                                                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Health        | `GET /api/health/live`, `GET /api/health/ready`                                                                                                                                                                             |
| Account       | `GET`/`PATCH /api/me`                                                                                                                                                                                                       |
| Organisations | `GET`/`POST /api/orgs`, `GET`/`PATCH`/`DELETE /api/orgs/:id`, members, invitations, audit events                                                                                                                            |
| Auctions      | `GET`/`POST /api/orgs/:id/auctions`, `GET`/`PATCH`/`DELETE …/auctions/:auctionId`, `POST …/status`, franchises, players, `POST …/players/import`, `GET …/auction-presets`                                                   |
| Live          | `GET …/auctions/:auctionId/live`, `POST …/live/start`, `next`, `sold`, `unsold`, `undo`, `pause`, `resume`, `end`; `GET …/live/events`, `GET …/live/reconcile`; Socket.IO at `/api/live` (`join`, `bid`, `autobid`, `time`) |
| Reports       | `GET …/auctions/:auctionId/report`, `GET …/auctions/:auctionId/report.csv`                                                                                                                                                  |
| Invitations   | `POST /api/invitations/preview`, `POST /api/invitations/accept`                                                                                                                                                             |

Every endpoint except health needs `Authorization: Bearer <Neon Auth JWT>`. Errors share one shape:
`{ "error": { "code", "message", "fields"?, "requestId" } }`.

**Control room**

- Picking a league opens its own control room: choose the franchise you will run, a format, and the
  rules of the room before it is created
- Three formats per league: a mega auction with the whole player list, an 11-player mini from a
  pool of 135 and a 5-player sprint from 60. Mini and sprint pools are drawn at random but keep the
  league's mix of roles, so every team can still build a whole side, and two fifths of each role's
  share come from its best-rated players, so every room has its stars
- Room rules set up front: time per bid (3 to 30 seconds, and every bid restarts the clock),
  unsold players coming back for another round, hidden upcoming players called at random, and the
  overseas limit per squad or no limit at all
- The creator becomes the owner of the franchise they picked, and bids for it by default
- Invite players shares the room's link; Start auction locks the setup and opens the live room in
  one step

## Auction presets

Presets live in `apps/api/presets/<id>/` as a `preset.json` (rules and franchises) and a
`players.csv`, with an optional `stats.json` of ratings and figures. The repository ships seven
leagues (IPL, Champions League, Pro Kabaddi, Big Bash, ISL and NBA, all-time squads, plus Ringside
Legends, a just-for-fun wrestling auction of fifty famous wrestlers with a badge drawn for it in
`apps/web/public/badges/`) and
`sample-league`,
a made-up league used only when no other preset is present. Private presets go in
`apps/api/presets/local/`, and their files in `apps/web/public/presets/<id>/`; both folders are
git-ignored. Shipped presets link their images, so a deployment shows them without any local files.
A player photo is an `Image` column in `players.csv` (an https URL, or a file name
in `apps/web/public/presets/<id>/players/`), or simply a file in that folder named after the player,
such as `virat-kohli.jpg`, or after the player's `Ref`. Players without a photo get an initials
badge. An action shot can end in `#focus=x,y,zoom` (the face's position in
percent and a zoom) so the badge frames the face. The competition's own emblem is a top-level `logo` (a file in that same folder) or
`logoUrl` in `preset.json`; it shows on the preset's card, in the auction header, the live room
and the projector view. An optional `modes` list in `preset.json` sets each format's purse, squad
size, overseas limit and pool size (`null` for the whole list); a league without one gets formats
worked out from its rules. A `sold.mp3` in the preset folder plays when a player is sold; without one, the room
synthesises its own fanfare.

### Data sources

- Cricket match data from [Cricsheet](https://cricsheet.org), under the Open Data Commons
  Attribution licence
- Player details from [Wikidata](https://www.wikidata.org), under CC0
- Player photos are linked from [Wikimedia Commons](https://commons.wikimedia.org); each preset's
  `photo-credits.json` lists the author and licence of every photo
- Team and league logos are linked from Wikipedia and belong to their owners. The Dugout is not
  affiliated with any league or team

## Scripts

| Command                 | Description                              |
| ----------------------- | ---------------------------------------- |
| `npm run dev`           | Start the web app and API with reload    |
| `npm run dev:auth`      | Run the offline Neon Auth stand-in       |
| `npm run build`         | Build all workspaces                     |
| `npm start`             | Run the built API                        |
| `npm run cluster`       | Run several API nodes behind Nginx       |
| `npm run cluster:smoke` | Check a running cluster through Nginx    |
| `npm run db:migrate`    | Apply database migrations                |
| `npm test`              | Run tests (needs PostgreSQL and Redis)   |
| `npm run test:e2e`      | Run the browser tests with Playwright    |
| `npm run check`         | Formatting, lint, types, tests and build |

## Project structure

```text
apps/
  api/        NestJS API, migrations and end-to-end tests
  web/        React client
packages/
  shared/     Validation schemas, roles and types used by both apps
deploy/
  nginx/      Load balancer configuration
  grafana/    Dashboard
  prometheus/ Alert rules
scripts/      Cluster runner, load tests and the demo
```
