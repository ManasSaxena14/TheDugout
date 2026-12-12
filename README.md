<div align="center">

<h1>THE&nbsp;&nbsp;DUGOUT</h1>

<h3>The hammer falls live.</h3>

<p>
  Real-time player auctions and tournaments for<br>
  <b>cricket</b> · <b>football</b> · <b>kabaddi</b> · <b>basketball</b> · <b>wrestling</b>
</p>

<h3><a href="https://thedugout-live.pages.dev">PLAY IT LIVE &nbsp;→&nbsp; thedugout-live.pages.dev</a></h3>

<p>
  <sub>No sign-up needed: choose <b>Try it as a guest</b>.<br>
  The server sleeps when idle, so the first visit can take a little longer while it wakes.</sub>
</p>

<table>
  <tr>
    <td align="center" width="25%"><h3>1,596</h3><sub>players ready to bid on</sub></td>
    <td align="center" width="25%"><h3>7</h3><sub>ready-made leagues</sub></td>
    <td align="center" width="25%"><h3>5</h3><sub>sports</sub></td>
    <td align="center" width="25%"><h3>1</h3><sub>link to fill the room</sub></td>
  </tr>
</table>

<p>
  An organiser runs the room from a laptop or a projector. Owners bid from their phones.<br>
  The squads they build go on to play a league or a knockout, scored ball by ball.<br>
  <b>Every screen sees the same price, the same clock and the same result at the same moment.</b>
</p>

<p>
  <a href="#what-it-does"><kbd>&nbsp;What it does&nbsp;</kbd></a>&nbsp;
  <a href="#system-design"><kbd>&nbsp;System design&nbsp;</kbd></a>&nbsp;
  <a href="#getting-started"><kbd>&nbsp;Run it locally&nbsp;</kbd></a>&nbsp;
  <a href="#deployment"><kbd>&nbsp;Deploy it&nbsp;</kbd></a>
</p>

<p>
  <a href="https://github.com/ManasSaxena14/TheDugout/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ManasSaxena14/TheDugout/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg"></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-22%20%7C%2024-5fa04e">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-row--level%20security-336791">
  <img alt="Redis" src="https://img.shields.io/badge/Redis-Lua%20%2B%20Streams-dc382d">
</p>

</div>

> **A personal project, not a commercial product.** The ready-made leagues use real player names,
> linked Wikimedia Commons photos and league-style presets for illustration only. The project is
> not affiliated with or endorsed by any player, team, league or governing body.

## Contents

- [Why this project exists](#why-this-project-exists)
- [What it does](#what-it-does)
- [System design](#system-design)
  - [Requirements](#requirements)
  - [Architecture](#architecture)
  - [The path of a bid](#the-path-of-a-bid)
  - [Live state in Redis](#live-state-in-redis)
  - [Durability and recovery](#durability-and-recovery)
  - [Scaling out](#scaling-out)
  - [Security and tenancy](#security-and-tenancy)
  - [Failure modes](#failure-modes)
  - [Key decisions and their costs](#key-decisions-and-their-costs)
- [Performance](#performance)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Testing](#testing)
- [Deployment](#deployment)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Credits and data sources](#credits-and-data-sources)
- [Licence](#licence)

## Why this project exists

A live auction looks simple: a player comes up, people bid, the hammer falls. Underneath it is a
small but demanding distributed systems problem. Eight people press a button within the same few
milliseconds, real money rules apply to every one of them (purse, squad size, overseas places, a
reserve to finish the squad), and every phone, laptop and projector in the room has to agree on
who leads and how many seconds are left. Phones sit on poor Wi-Fi, servers restart, and nothing
that was accepted may ever be lost or applied twice.

The Dugout is my answer to that problem, built end to end in TypeScript and designed to run on
free hosting tiers without giving up correctness.

## What it does

**Set up a league.** Start from a ready-made league or from scratch. Choose the sport, teams,
purse, squad limits, overseas cap and bid increments, or describe the room in a sentence ("8 teams,
₹100 Cr purse, 18 players each, 15 second clock") and have the form filled in. Import players from
CSV or pick a mega, mini or sprint format that draws a balanced pool.

**Run the auction.** Open ascending bids with a soft close, or sealed bids that can be revised
until the clock ends. Auto-bid ceilings, bots for teams nobody claimed, players called set by set,
an unsold round, a projector view and a voice auctioneer. Pace, visibility and the unsold round can
all change mid-auction. In football every squad also signs a manager, who sits outside the playing
eleven.

**Build the sides.** Team sheets in each sport's shape: batting orders, football formations with a
manager on the touchline, kabaddi sevens and basketball fives. Line-ups, an AI squad review with a
rule-based fallback, results dashboards and CSV export.

**Play it out.** League, knockout or league-then-playoff fixtures drawn automatically. Ball-by-ball
cricket, raid-by-raid kabaddi and goal-by-goal football scoring with undo, and points tables that
follow each sport's rules (net run rate, the kabaddi close-defeat point, penalty shootouts). A
tournament can also run on its own, with teams entered by hand.

**Share it.** Room links anyone can join as a guest, and phone-sized share cards for results,
squads, tables and matches.

The complete list is in [docs/features.md](docs/features.md).

## System design

This section is a summary. The full design, with the data model, every state transition and the
reasoning behind each choice, is in [docs/architecture.md](docs/architecture.md).

### Requirements

| Property    | Target                                                                                  |
| ----------- | --------------------------------------------------------------------------------------- |
| Correctness | Exactly one winner per bid race; no purse, squad or overseas limit can ever be exceeded |
| Latency     | 99% of bids judged within 50 ms; a bid reaches every screen in well under 100 ms        |
| Durability  | No accepted bid or sale is lost if Redis, a node or a connection fails                  |
| Fairness    | The clock belongs to the server; a slow phone never wins or loses a lot unfairly        |
| Isolation   | No league can read or change another league's data, enforced in two independent places  |
| Cost        | Runs on free tiers: one web service, a serverless PostgreSQL and a small Redis          |

### Architecture

```mermaid
flowchart LR
  subgraph Clients
    P[Phones<br/>team owners]
    L[Laptop<br/>auctioneer]
    J[Projector<br/>view only]
  end

  N[Nginx or the<br/>platform's router]

  subgraph API["API nodes (stateless, any number)"]
    A1[NestJS on Fastify<br/>Socket.IO gateway<br/>background workers]
  end

  R[(Redis<br/>live state, event streams,<br/>deadlines, broadcast bus)]
  PG[(PostgreSQL<br/>event log, purse ledger,<br/>row-level security)]
  NA[Neon Auth<br/>Ed25519 JWTs]
  GQ[Groq<br/>optional]

  P & L & J -- HTTPS + WebSocket --> N --> A1
  A1 -- atomic Lua scripts --> R
  R -- consumer-group workers --> PG
  A1 --> PG
  A1 -. verify tokens .-> NA
  A1 -. commentary and reviews .-> GQ
```

| Component  | Responsibility                                                                                          |
| ---------- | ------------------------------------------------------------------------------------------------------- |
| Web        | React 19 single-page app: live room, organiser console, projector view, scorer's pad, share cards       |
| API        | NestJS on Fastify: REST for setup and reports, Socket.IO for the live channel, workers on every node    |
| Shared     | Zod schemas, roles, sport rules, bid rules and the scoring engine, imported by both the web and the API |
| Redis      | The running auction: current lot, purses, clocks, request cache, event streams, cross-node broadcast    |
| PostgreSQL | The system of record: tenants, auctions, an append-only event log, a double-entry ledger, tournaments   |
| Neon Auth  | Sign-up, sign-in and one-time codes; the API only verifies its short-lived tokens                       |

The API holds no state between requests. Every node runs the same code, including the background
workers, and all coordination goes through Redis primitives that admit exactly one winner: Lua
scripts, consumer groups and sorted-set claims.

### The path of a bid

```mermaid
sequenceDiagram
  autonumber
  participant Phone
  participant Node as API node
  participant Redis
  participant Worker as Persistence worker
  participant PG as PostgreSQL
  participant Others as Every other screen

  Phone->>Node: bid { amount seen, player, requestId }
  Node->>Node: rate limit, membership, team ownership
  Node->>Redis: EVALSHA bid script
  Note over Redis: one atomic step: cached reply? lot open? right player?<br/>amount = price + increment? purse, reserve, squad, overseas?<br/>apply, bump seq, extend clock, append event
  Redis-->>Node: accepted (seq 42) or a typed refusal
  Node-->>Phone: ack, the pending state resolves
  Node->>Others: live:bid delta through the stream adapter
  Worker->>Redis: XREADGROUP
  Worker->>PG: INSERT ... ON CONFLICT DO NOTHING
  Worker->>Redis: XACK
```

The bid script is the only place a bid is judged. Redis runs scripts one at a time, so two bids
sent in the same millisecond are strictly ordered: the second is judged against the price the
first set and is refused as stale. Each bid names the player it is for and the exact price the
bidder saw, so a bid that arrives after the hammer can never land on the next player or be charged
at a higher price. A retried request is answered from a cached reply and never applied twice.

Refusals are typed (`stale_amount`, `moved_on`, `insufficient_purse`, `purse_reserve`,
`squad_full`, `manager_only`, `overseas_full`, `closed`, and so on). The same checks live in the
shared package, so the bid button can say why a team cannot bid before anything is sent, while the
server remains the only authority. The phone shows a pending state until the server answers.

### Live state in Redis

All keys for one auction share a hash tag, so the whole auction maps to one cluster slot and a
script can change all of it atomically.

| Key                 | Type       | Holds                                                                    |
| ------------------- | ---------- | ------------------------------------------------------------------------ |
| `live:{a}`          | hash       | phase, sequence number, current lot, and the rules a bid is judged by    |
| `live:{a}:teams`    | hash       | purse, squad size, overseas count and manager count per team             |
| `live:{a}:events`   | stream     | everything that happened, waiting to be written to PostgreSQL            |
| `live:{a}:req:<id>` | string     | the reply to a bid request, kept two minutes so a retry is answered      |
| `live:{a}:sealed`   | hash       | each team's hidden bid for the open lot                                  |
| `live:{a}:proxy`    | hash       | auto-bid ceilings for the open lot                                       |
| `live:deadlines`    | sorted set | auctions by when their open lot closes, polled by every node's hammer    |
| `live:next`         | sorted set | auctions by when their next player comes up, claimed by exactly one node |

Lots close on Redis time (`TIME` inside the script), so every node agrees on when a lot ends.
Clients estimate their offset from the fastest of recent round trips, so the countdown on a phone
matches the server within a few milliseconds and never jumps backwards.

### Durability and recovery

Redis is treated as fast but disposable; PostgreSQL is the record.

- **At-least-once delivery, exactly-once effect.** A consumer group hands each event to one worker.
  Entries a crashed worker never acknowledged are claimed again. The log is unique on
  `(auction_id, seq)` and a sale only settles while the player is still available, so a duplicate
  delivery changes nothing.
- **Poison events** move to a dead-letter stream after a set number of attempts instead of blocking
  the rest. Backlog and dead-letter counts are exported as metrics.
- **Replay** is a pure function from a snapshot and the events after it to the live state. Recovery
  and the tests share it.
- **Losing Redis completely** is survivable. On the next request the room is rebuilt from
  PostgreSQL, comes back paused with the price and leader intact, and waits for the auctioneer.
- **Money** lives in a double-entry ledger written in the same transaction as the player's status.
  A deferred database trigger rejects any transaction that does not balance or would overdraw a
  team, whatever the application code does.
- **Undo** is itself an event, accepted only while nothing has happened since the call it reverses.
- **Reconcile** compares the live room, the replayed log and the ledger, and reports any difference.

### Scaling out

- Nodes share nothing in memory; any node can serve any request for any auction.
- Room broadcasts travel through the Socket.IO Redis Streams adapter, so a bid accepted on one node
  reaches a phone connected to another. Unlike pub/sub, streams survive a brief disconnect.
- The live channel is WebSocket-only, so a connection stays on one node for its whole life and the
  load balancer needs no sticky sessions.
- On `SIGTERM` a node fails its readiness check, waits for the load balancer, tells clients to move
  with jitter, finishes in-flight work, flushes pending events and exits, with a hard deadline.
- CI starts three nodes behind a real Nginx and stops one of them under load.

### Security and tenancy

| Layer            | Control                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Identity         | Short-lived Ed25519 JWTs from Neon Auth, verified against the published keys; no server sessions         |
| Guests           | 12-hour tokens signed by the API, with an address on a reserved domain that can never receive mail       |
| Authorisation    | Five roles (owner, organiser, auctioneer, team owner, viewer), checked by permission rather than by name |
| Tenant isolation | Every query runs in a transaction that sets the tenant, and PostgreSQL row-level security is forced      |
| Requests         | Same-origin checks on every write, a strict content security policy, Zod validation at every boundary    |
| Abuse            | A Redis token bucket shared by all nodes, with a policy per action, plus a per-connection bid limit      |
| Exports          | CSV cells that a spreadsheet could run as formulas are escaped                                           |
| Audit            | Membership and role changes are recorded with the actor, the target and the IP address                   |

The application connects as a role that is subject to row-level security. Only migrations and
backups use the owner role, so a forgotten `WHERE` clause returns nothing instead of another
league's data.

### Failure modes

Each row below is covered by an automated test or a CI job.

| Failure                                 | What happens                                                            |
| --------------------------------------- | ----------------------------------------------------------------------- |
| Redis loses everything mid-lot          | The room is rebuilt from PostgreSQL, comes back paused, and resumes     |
| A node crashes after reading an event   | Another node claims the event and writes it once                        |
| An event keeps failing to persist       | It is dead-lettered after N attempts; the rest of the stream carries on |
| A node stops mid-lot                    | Its sockets reconnect elsewhere and another node closes the lot on time |
| Two bids in the same millisecond        | One is accepted, the other is refused as stale                          |
| A bid is retried after a timeout        | It is answered from the cached reply and never applied twice            |
| A bid arrives after the hammer          | It is refused and cannot land on the next player                        |
| Two scorers write to one match          | The second write carries a stale sequence number and is refused         |
| A bug writes an unbalanced ledger entry | PostgreSQL rejects the transaction                                      |

### Key decisions and their costs

| Decision                                        | Why                                                                                               | Cost                                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Redis Lua for the bid path, not row locks       | A bid race is microseconds of contention on one row; a single-threaded script orders it in memory | Redis becomes critical state, so every change is also persisted as an event |
| Event sourcing for auctions and matches         | Both are sequences of facts that need undo and must be rebuilt after a crash                      | Two models that must agree, checked by the reconcile endpoint               |
| Redis Streams over pub/sub                      | Streams persist, support consumer groups and can be re-read after a disconnect                    | Streams need trimming and acknowledgement                                   |
| WebSocket-only transport                        | No long-polling fallback means no sticky sessions at the load balancer                            | Very old browsers are not supported                                         |
| Row-level security on top of application checks | The database guarantees isolation even if a query forgets its filter                              | Every query must run inside a tenant transaction                            |
| One shared package for rules and scoring        | The browser responds instantly and can never disagree with the server about the rules             | A build step for the shared package before the apps                         |
| One deployable on the free tier                 | The API serves the web app from the same origin: no CORS, and the socket shares the address       | The web and API scale together                                              |

## Performance

Measured on one laptop (Apple M3, 8 cores) running the API, PostgreSQL, Redis and the load
generator together. The method and the raw results are in
[docs/architecture.md](docs/architecture.md#performance).

| Scenario                              | Result                                                                |
| ------------------------------------- | --------------------------------------------------------------------- |
| 100 live bidders on one node          | 13,758 bid attempts; judged in 1.7 / 20 / 84 ms (p50 / p95 / p99)     |
| A bid reaching every screen           | 2.6 / 7.7 / 16 ms (p50 / p95 / p99)                                   |
| Live snapshot reads at 800 a second   | p95 from 907 ms to 2.4 ms after moving a hot count into Redis         |
| Correctness of the record after a run | Every sequence once and in order; every sale at the last accepted bid |
| Landing page, Lighthouse, production  | Accessibility 100, SEO 100, Best Practices 96, Performance 96 desktop |

The web build ships production React, pre-compressed Brotli and gzip assets, route-level code
splitting, and photos fetched as thumbnails at the size they are shown.

## Tech stack

| Layer         | Technology                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------- |
| Web           | React 19, React Router 7, TanStack Query, Tailwind CSS 4, Radix UI, GSAP, Vite                 |
| API           | NestJS on Fastify, Socket.IO, Zod, Pino, jose                                                  |
| Data          | PostgreSQL with Drizzle and row-level security; Redis with Lua, Streams and sorted sets        |
| Identity      | Neon Auth with Ed25519 JWTs, and self-signed guest sessions                                    |
| Scale         | Nginx, the Socket.IO Redis Streams adapter, graceful shutdown                                  |
| Observability | Prometheus metrics, a Grafana dashboard, alert rules, structured logs                          |
| Quality       | Vitest, fast-check, Playwright, axe, ESLint, Prettier, strict TypeScript                       |
| Delivery      | GitHub Actions (CI, cluster test, browser tests, backups, uptime), Render and Cloudflare Pages |

## Getting started

**Prerequisites:** Node.js 22.13 or later, PostgreSQL 15 or later and Redis 7 or later. No Docker
is needed.

Row-level security does not apply to superusers, so create an application role first:

```bash
psql -d postgres -c "CREATE ROLE dugout LOGIN PASSWORD 'choose-a-password'"
createdb --owner=dugout dugout
```

Then install, configure and run:

```bash
npm ci
cp .env.example .env    # set DATABASE_URL to the dugout role
npm run dev:auth        # offline sign-in on :4400, in its own terminal
npm run db:migrate
npm run dev             # web on http://localhost:5173, API on :4000
```

The offline sign-in server speaks the same protocol as Neon Auth and prints one-time codes in its
terminal, so the whole app works without any account. Setting `GROQ_API_KEY` turns on the AI
features; without it every feature uses its plain fallback.

| Script               | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| `npm run dev`        | Shared package, API and web app in watch mode                       |
| `npm run build`      | Production build of every workspace                                 |
| `npm start`          | Runs the built API, which also serves the built web app             |
| `npm run db:migrate` | Applies the SQL migrations in order                                 |
| `npm run check`      | Formatting, lint, types, every test and the build, as CI does       |
| `npm run cluster`    | Three API nodes behind Nginx on http://localhost:8080               |
| `npm run load:bids`  | Socket.IO bid storm with latency percentiles and a record check     |
| `npm run demo`       | A live auction that runs itself, with one simulated bidder per team |

## Testing

| Layer             | Tools                             | What it covers                                                                  |
| ----------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| Unit and property | Vitest, fast-check                | Bid rules, lot ordering, scoring, standings, the ledger under random operations |
| Integration       | Vitest, real PostgreSQL and Redis | The Nest app over HTTP and Socket.IO: auctions, live rooms, recovery, tenancy   |
| Browser           | Playwright, axe                   | A live auction across two browsers, ball-by-ball scoring, WCAG 2.2 AA scans     |
| Cluster           | Nginx, three nodes                | Traffic reaches every node, and stopping one under load fails nothing           |

Around 350 unit, property and integration tests run on every push, on Node 22 and 24.

```bash
npm test                 # unit, property and integration tests
npm run test:e2e         # browser tests against the built app
```

## Deployment

The product runs on free tiers only:

| Piece            | Service                                                     |
| ---------------- | ----------------------------------------------------------- |
| Web app          | Cloudflare Pages, forwarding `/api` through `functions/api` |
| API              | Render web service, from `render.yaml`                      |
| PostgreSQL       | Neon, with Neon Auth for sign-in                            |
| Redis            | Redis Cloud, eviction set to `noeviction`                   |
| Email (optional) | Any SMTP provider, for emailed invitations                  |
| AI (optional)    | Groq                                                        |

A free API instance sleeps when idle, and nothing keeps it awake. The page itself comes from
Cloudflare's edge, so it opens at once, and its first request wakes the API, the database and
Redis while the visitor reads. Cloudflare forwards `/api` to Render, so the browser still sees one
origin: no CORS, and the live socket works unchanged. The API can also serve the web app itself
from one Render service, with no Cloudflare at all. The full guide, including every configuration
variable, is in [docs/operations.md](docs/operations.md).

## Repository layout

```text
apps/
  api/          NestJS API: REST, Socket.IO gateway, workers, SQL migrations, integration tests
    presets/    ready-made leagues: players, teams, stats and photo credits
  web/          React app: landing page, live room, organiser console, projector, scorer's pad
packages/
  shared/       schemas, roles, sport rules, bid rules, lot ordering and the scoring engine
e2e/            Playwright browser tests
functions/      Cloudflare Pages function that forwards /api to the API
deploy/         Nginx configuration, Prometheus alert rules and a Grafana dashboard
scripts/        cluster runner, load tests (Socket.IO and k6) and a scripted demo
docs/           architecture, features, API reference and operations
```

## Documentation

| Document                             | Contents                                                                         |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| [Architecture](docs/architecture.md) | Requirements, components, data model, bid path, recovery, scaling and trade-offs |
| [Features](docs/features.md)         | Everything the product does, by area and by sport                                |
| [API](docs/api.md)                   | REST endpoints, the error model and the live socket protocol                     |
| [Operations](docs/operations.md)     | Local setup, testing, the cluster, deployment, configuration and backups         |

## Contributing

Issues and pull requests are welcome. Before opening a pull request, run `npm run check`, which is
the same gate CI applies. Commits follow [Conventional Commits](https://www.conventionalcommits.org)
(`feat:`, `fix:`, `perf:`, `docs:` and so on), and a change to the bid rules should come with a test
in both the shared package and the live integration suite, since the two must never disagree.

## Credits and data sources

- Cricket figures from [Cricsheet](https://cricsheet.org), under the Open Data Commons Attribution
  Licence
- Player details from [Wikidata](https://www.wikidata.org), released under CC0
- Player photos linked from [Wikimedia Commons](https://commons.wikimedia.org) and credited one by
  one in each preset's `photo-credits.json`

Team and league names and logos belong to their owners and are used only to illustrate the presets.

## Licence

The source code is released under the [MIT Licence](LICENSE). The licence covers the code in this
repository only. It does not cover the linked player photos, which keep their own Commons
licences, or any team, league or player names and marks.
