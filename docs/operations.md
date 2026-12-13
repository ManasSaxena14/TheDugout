# Operations

How to run The Dugout locally, as a cluster and in production, and how to keep it healthy.

- [Local development](#local-development)
- [Testing](#testing)
- [Running a cluster](#running-a-cluster)
- [Deployment](#deployment)
- [Configuration](#configuration)
- [Observability](#observability)
- [Backups and uptime](#backups-and-uptime)
- [Load tests and the demo](#load-tests-and-the-demo)
- [Presets](#presets)

## Local development

**Requirements:** Node.js 22.13 or later, PostgreSQL 15 or later, Redis 7 or later. On macOS:

```bash
brew install node postgresql@15 redis
brew services start postgresql@15
brew services start redis
```

Row-level security does not apply to superusers, so the app needs a role of its own:

```bash
psql -d postgres -c "CREATE ROLE dugout LOGIN PASSWORD 'choose-a-password'"
createdb --owner=dugout dugout
```

```bash
npm ci
cp .env.example .env        # set DATABASE_URL to the dugout role
npm run dev:auth            # offline sign-in on :4400, in its own terminal
npm run db:migrate
npm run dev                 # web on :5173, API on :4000
```

The offline sign-in stand-in serves the same endpoints as Neon Auth and signs tokens the same way;
one-time codes are printed in its terminal. To use a real Neon project instead, enable Auth and
Email OTP in the Neon console, add `http://localhost:5173` to the trusted domains, and put the Auth
URL in `NEON_AUTH_URL` and `VITE_NEON_AUTH_URL`. In development, emails are printed to the API log.

## Testing

| Command            | What it runs                                                                    |
| ------------------ | ------------------------------------------------------------------------------- |
| `npm test`         | Unit, property and integration tests (Vitest) against real PostgreSQL and Redis |
| `npm run test:e2e` | Playwright in Chromium against the built app, with an axe accessibility scan    |
| `npm run check`    | Formatting, lint, types, all tests and the build: the same gate CI runs         |

Integration tests start the real Nest application per file and drive it over HTTP and Socket.IO.
Property tests (fast-check) throw random operation and bid sequences at the ledger and the bid rules
to show the books always balance and no limit can be exceeded. Browser tests run a live auction
across two browsers, score a cricket match ball by ball, set up a tournament without an auction,
scan pages for WCAG 2.2 AA problems and check twelve pages on a phone screen for sideways scrolling.

```bash
npx playwright install chromium
VITE_NEON_AUTH_URL=http://localhost:4400/neondb/auth npm run build
npm run test:e2e
```

CI (`.github/workflows/ci.yml`) runs the full gate on Node 22 and 24, smoke-tests the built server,
runs a three-node cluster behind Nginx and stops one node under load, and runs the browser tests.

## Running a cluster

With Nginx installed, this runs three API nodes on ports 4001–4003 behind Nginx on
http://localhost:8080, which also serves the built web app:

```bash
npm run build
npm run cluster                       # --nodes 5 --port 9000 to change the shape
npm run cluster:smoke                 # traffic reaches every node; stopping one fails nothing
```

Stop a node with `kill -TERM <pid>` during a live lot and the room carries on from another node.
Set `APP_ORIGIN` to the Nginx address before signing in. The configuration is
`deploy/nginx/nginx.conf.template`.

## Deployment

The API runs on Render from `render.yaml`. The web app runs on Cloudflare Pages, which serves the
page from its edge and forwards every `/api` request, the live sockets included, to Render through
`functions/api/[[path]].js`. The browser sees one origin, so there is no cross-origin setup. The
page opens at once even while the API sleeps, and its first request wakes it.

1. Create a Neon project with Auth enabled, and a Redis Cloud database with eviction set to
   `noeviction` (streams must never be evicted).
2. In Render, create a Blueprint from this repository. Set `DATABASE_URL`, `REDIS_URL`,
   `NEON_AUTH_URL` and `VITE_NEON_AUTH_URL`. Add `GROQ_API_KEY` to turn on the AI features.
   Email is optional: without it organisers copy each invitation link and send it themselves. To
   have the server email them too, add `SMTP_URL` and `EMAIL_FROM` for any SMTP provider (Render's
   free tier blocks the usual mail ports, so use one that also listens on 2525).
3. In Cloudflare, create a Pages project from this repository with build command
   `npm ci && npm run build:shared && npm run build -w @thedugout/web`, output directory
   `apps/web/dist`, and root directory left empty. Set `VITE_NEON_AUTH_URL`, `NODE_VERSION` (24)
   and `API_ORIGIN` (the Render service URL).
4. Set `APP_ORIGIN` in Render to the Pages address, and add that address to Neon Auth's trusted
   domains.

The build writes `dist/_headers` with the same security and caching headers the API sends when it
serves pages. `TRUST_PROXY` stays on, and the forwarder sets `x-forwarded-for` to the visitor's
address, so rate limits and audit records see visitors rather than Cloudflare. To run everything
from Render alone instead, leave `WEB_DIST` set and point `APP_ORIGIN` at the Render address.

The build runs migrations before the new version starts. On the free plan the service sleeps after
15 idle minutes, so waking is kept short:

- The API ships as one bundled file with a compile cache built at deploy time, and answers about
  0.35 s after the process starts (0.95 s unbundled)
- The first database connection allows up to 10 s, the time a suspended Neon database needs to wake
- The mail library loads on the first message rather than at start, and the logger's date formatter
  is built on first use, which together cut about a quarter of the CPU spent loading modules; that
  matters on the free plan's fraction of a core
- The web app asks `/api/health/ready` as soon as a page opens, so the server, database and Redis
  wake while the visitor reads, not when they first click
- Until the server answers, every request the visitor makes, writes and guest sign-in included,
  waits for it rather than failing, and the page says the server is starting; once it answers, the
  page says so for three seconds. Requests the page makes on its own, such as the front-page list,
  wait without a message, and nothing is shown when the server was already up
- After that, reads retry through 502–504 if a running server restarts, for a deploy for example
- Nothing pings the service to hold it awake: it sleeps when unused and starts when someone opens
  the link

For real events, use an always-on instance: the free plan is suitable for demos and trials.

## Configuration

The API validates its environment at start-up and refuses to run with a missing or unsafe setting.

| Variable                                           | Default                 | Purpose                                                                                           |
| -------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                     | required                | PostgreSQL connection string for the application role                                             |
| `REDIS_URL`                                        | required                | `redis://` or `rediss://`                                                                         |
| `NEON_AUTH_URL` / `VITE_NEON_AUTH_URL`             | required                | Neon Auth URL, read by the API and the web build                                                  |
| `APP_ORIGIN`                                       | `http://localhost:5173` | Origin of the web app, for same-origin checks and email links                                     |
| `GUEST_TOKEN_SECRET`                               | required in production  | Signs guest sessions (32+ characters, shared by every node)                                       |
| `METRICS_TOKEN`                                    | off in production       | Bearer token for `/api/metrics`                                                                   |
| `EMAIL_TRANSPORT` / `SMTP_URL` / `EMAIL_FROM`      | `log`                   | `smtp` if `SMTP_URL` is set, else `off` in production                                             |
| `EMAIL_POLL_INTERVAL_MS`                           | `60000`                 | Backstop look for unsent mail; new mail is sent the moment it is queued                           |
| `GROQ_API_KEY` / `GROQ_MODEL` / `GROQ_FAST_MODEL`  | off                     | AI features; without a key every feature uses its plain fallback                                  |
| `HOST` / `PORT`                                    | `127.0.0.1` / `4000`    | Listen address                                                                                    |
| `TRUST_PROXY`                                      | `false`                 | Read client addresses from `X-Forwarded-For`                                                      |
| `NODE_ID`                                          | host name and PID       | Names the node in logs and `X-Served-By`                                                          |
| `WEB_DIST`                                         | none                    | Built web app to serve from the API's origin                                                      |
| `REDIS_KEY_PREFIX`                                 | `dg:`                   | Namespace on a shared Redis                                                                       |
| `LOG_LEVEL`                                        | `info`                  | Pino log level                                                                                    |
| `DEPENDENCY_TIMEOUT_MS` / `DB_CONNECT_TIMEOUT_MS`  | `2000` / `10000`        | Limits for database and Redis calls, and for the first connection                                 |
| `LIVE_OPEN_MS` / `LIVE_EXTEND_MS`                  | `15000` / `10000`       | Default time for the first bid, and the time a bid leaves on the clock                            |
| `LIVE_AUTO_NEXT` / `LIVE_NEXT_MS` / `LIVE_SALE_MS` | `true` / `0` / `3800`   | Whether the next player comes up on its own, after what pause, and how long the sale moment lasts |
| `LIVE_WORKER_INTERVAL_MS` / `LIVE_RETRY_IDLE_MS`   | `1000` / `3000`         | Event writer pace while events come in (it rests when none do), and the wait before a retry       |
| `LIVE_MAX_DELIVERIES` / `LIVE_SNAPSHOT_EVERY`      | `5` / `50`              | Attempts before dead-lettering, and events between snapshots                                      |
| `SHUTDOWN_DRAIN_MS` / `SHUTDOWN_TIMEOUT_MS`        | `1000` / `15000`        | Pause for the load balancer on shutdown, and the hard limit                                       |

## Observability

- **Metrics** at `GET /api/metrics` in Prometheus format: bid latency by format and outcome, request
  latency by route template, live connections, lots closed, events persisted and dead-lettered, and
  the event backlog. Labels are bounded sets, never IDs
- **Dashboard and alerts**: `deploy/grafana/dugout-dashboard.json` imports into Grafana (Grafana
  Cloud's free tier works); `deploy/prometheus/alerts.yml` holds the alert rules, each with what to
  check first
- **Service objectives** behind the alerts: 99% of bids judged within 50 ms, fewer than 1% of API
  requests failing, and the Redis-to-PostgreSQL backlog under 500 events
- **Logs** are JSON from Pino, each line with the node and request ID. The same ID is returned in
  `X-Request-ID` and in every error body
- **Status page** in the app shows API, database and Redis health, plus usage: auctions run and
  matches played each month, and how many leagues return in a later month
- **Reconcile** (`GET …/live/reconcile`) compares an auction's live state, replayed log and ledger

## Backups and uptime

**Backups.** `.github/workflows/backup.yml` dumps the database nightly, restores the dump into a
fresh PostgreSQL on the runner to prove it is usable, and keeps it for 30 days as an artifact
encrypted with AES-256. It needs the `BACKUP_DATABASE_URL` (the owner role, since the application
role cannot read past row-level security) and `BACKUP_PASSPHRASE` secrets; set `PG_MAJOR` if the
server is not PostgreSQL 17. To restore:

```bash
gh run download --name dugout-<time>
gpg --decrypt dugout-<time>.dump.gpg > dugout.dump
pg_restore --no-owner --no-acl --dbname="$TARGET_DATABASE_URL" dugout.dump
```

**Uptime.** `.github/workflows/uptime.yml` checks readiness (database and Redis) every hour. When
the site is down it opens an issue labelled `outage`, comments each hour it stays down, and closes
it on recovery.

## Load tests and the demo

```bash
npm run load:bids -- --clients 100 --lots 5 --seconds 6     # live bidding over Socket.IO
npm run load:http -- --rate 800                              # reads with k6
npm run demo                                                 # a full auction with simulated bidders
```

Both load tests verify the record in PostgreSQL after the run. Results are written to
`load-results/` and summarised in [architecture.md](architecture.md#performance). The demo creates
an auction from the first preset in your league, prints links to the room, the projector and the
results, and runs it through the same live channel and rules as a browser (`--lots 20`,
`--format sealed`).

## Presets

A preset is a folder in `apps/api/presets/<id>/`:

| File                 | Contents                                                                              |
| -------------------- | ------------------------------------------------------------------------------------- |
| `preset.json`        | Sport, currency, rules, teams in display order, optional formats and featured details |
| `players.csv`        | The player pool: name, role, country, base price, set, optional image                 |
| `stats.json`         | Optional career figures and ratings                                                   |
| `photo-credits.json` | Author and licence of every linked photo                                              |

Private presets go in `apps/api/presets/local/` and their images in
`apps/web/public/presets/<id>/`; both are git-ignored. Players without a photo get an initials
badge. Shipped presets link their images, so a deployment needs no local files.

**Data sources.** Cricket figures from [Cricsheet](https://cricsheet.org) (Open Data Commons
Attribution), player details from [Wikidata](https://www.wikidata.org) (CC0), photos linked from
[Wikimedia Commons](https://commons.wikimedia.org) with credits per preset. Team and league names
and logos belong to their owners; the project is not affiliated with any of them.
