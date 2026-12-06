# The Dugout

**A real-time, multi-sport player auction and tournament platform.** Organisers run a live auction
from a laptop or projector, team owners bid from their phones, and the squads they build go on to
play a league or knockout that the host scores ball by ball, with every screen in step.

[![CI](https://github.com/ManasSaxena14/TheDugout/actions/workflows/ci.yml/badge.svg)](https://github.com/ManasSaxena14/TheDugout/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Node.js](https://img.shields.io/badge/Node.js-22%20%7C%2024-5fa04e)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-row--level%20security-336791)
![Redis](https://img.shields.io/badge/Redis-Lua%20%2B%20Streams-dc382d)

Built with TypeScript end to end: React 19 on the web, NestJS on Fastify for the API, Redis for the
live auction, PostgreSQL as the system of record, and Socket.IO for the live channel.

> **Demo project.** The ready-made leagues use real player names, linked Wikimedia Commons photos
> and league-style presets purely for illustration. The project is not affiliated with or endorsed
> by any player, team, league or board, and it is not a commercial product.

## Engineering highlights

- **Exactly one winner per bid race.** Every bid is judged by a single Redis Lua script that checks
  price, increment, purse, squad and overseas limits and applies the result atomically. Two bids in
  the same millisecond are strictly ordered; retries are idempotent.
- **Event-sourced and crash-safe.** Every auction and match event goes to a Redis stream and is
  persisted to an append-only PostgreSQL log by consumer-group workers with retries and a
  dead-letter stream. A pure replay rebuilds any room after Redis loses everything.
- **Money that cannot go wrong.** Purses live in a double-entry ledger; PostgreSQL itself rejects
  any transaction that does not balance or would overdraw a team. Property tests attack it with
  random operation sequences.
- **Stateless, horizontally scalable nodes.** Any node serves any auction; broadcasts cross nodes
  through Redis Streams; hammer and persistence work is claimed by exactly one node. CI runs three
  nodes behind Nginx and kills one under load.
- **Server-authoritative clock.** Lots close on Redis time with a soft close; clients estimate
  their offset from the fastest recent round trip, so a slow phone never wins or loses unfairly.
- **Tenant isolation enforced twice.** Application permission checks, plus PostgreSQL row-level
  security forced on every tenant table.
- **Measured, not assumed.** 100 concurrent bidders: bids judged in 1.7 ms p50 and reach every
  screen in 7.7 ms p95 on one node, with the record verified in PostgreSQL after each run.
- **Tested at every layer.** 330+ unit, property and integration tests against real PostgreSQL and
  Redis, Playwright browser tests with an axe accessibility scan, and failure drills in CI.

## Architecture

```mermaid
flowchart LR
  C[Phones, laptop,<br/>projector] -- HTTPS + WebSocket --> N[Nginx]
  N --> A[Stateless API nodes<br/>NestJS + Socket.IO]
  A -- atomic Lua scripts --> R[(Redis<br/>live state, streams,<br/>deadlines, bus)]
  R -- consumer-group workers --> P[(PostgreSQL<br/>event log, ledger,<br/>row-level security)]
  A --> P
  A -. JWT verification .-> I[Neon Auth]
```

```mermaid
sequenceDiagram
  participant O as Owner's phone
  participant A as API node
  participant R as Redis
  participant P as PostgreSQL
  O->>A: bid { amount seen, player, requestId }
  A->>R: bid script (one atomic step)
  R-->>A: accepted, seq 42
  A-->>O: ack
  A-)O: live:bid to every screen, on every node
  R-)P: event persisted once by a worker
```

The full design, including the data model, recovery, scaling, failure modes and trade-offs, is in
**[docs/architecture.md](docs/architecture.md)**.

## What it does

**Run an auction.** Start from a ready-made league or from scratch, in cricket, football, kabaddi,
basketball or wrestling. Open or sealed bids, auto-bid ceilings, bots for unclaimed teams, players
called set by set, and pace, visibility and unsold rounds changeable mid-auction. A projector view,
a voice auctioneer and a sale moment the next lot waits for.

**Build the sides.** Team sheets in each sport's shape (batting orders, football formations,
kabaddi sevens, basketball fives), ranked line-ups, an AI squad review with a rule-based fallback,
results dashboards and CSV export.

**Play it out.** League, knockout or league-then-playoff fixtures, drawn automatically. Live
ball-by-ball cricket, raid-by-raid kabaddi and goal-by-goal football scoring with undo, sport-true
points tables (net run rate, kabaddi bonus points, penalty shootouts), or a tournament on its own
with teams entered by hand.

**Share it.** Room links that anyone can join as a guest, and phone-sized share cards for results,
squads, tables and matches, sent straight to a WhatsApp group.

See **[docs/features.md](docs/features.md)** for the complete list.

## Performance

Measured on one laptop (Apple M3, 8 cores) running the API, PostgreSQL, Redis and the load generator
together. Full method and results in [docs/architecture.md](docs/architecture.md#performance).

| Scenario                          | Result                                                         |
| --------------------------------- | -------------------------------------------------------------- |
| 100 live bidders, one node        | 13,758 bid attempts; judged 1.7 / 20 / 84 ms (p50 / p95 / p99) |
| Bid delivered to every screen     | 2.6 / 7.7 / 16 ms (p50 / p95 / p99)                            |
| Live snapshot reads at 800/s      | p95 from 907 ms to 2.4 ms after moving a hot count into Redis  |
| Record correctness after each run | Every sequence once and in order; every sale at the last bid   |

## Tech stack

| Layer         | Technology                                                                   |
| ------------- | ---------------------------------------------------------------------------- |
| Web           | React 19, React Router, TanStack Query, Tailwind CSS 4, Radix UI, GSAP, Vite |
| API           | NestJS on Fastify, Socket.IO, Zod, Pino, jose                                |
| Data          | PostgreSQL (Drizzle, row-level security), Redis (Lua, Streams, sorted sets)  |
| Identity      | Neon Auth with Ed25519 JWTs, self-signed guest sessions                      |
| Scale         | Nginx, Socket.IO Redis Streams adapter, graceful shutdown                    |
| Observability | Prometheus metrics, Grafana dashboard, alert rules, structured logs          |
| Quality       | Vitest, fast-check, Playwright, axe, ESLint, Prettier, strict TypeScript     |
| Delivery      | GitHub Actions (CI, cluster test, browser tests, backups, uptime), Render    |

## Getting started

Requires Node.js 22.13+, PostgreSQL 15+ and Redis 7+.

```bash
npm ci
cp .env.example .env    # point DATABASE_URL at a non-superuser role
npm run dev:auth        # offline sign-in stand-in, in its own terminal
npm run db:migrate
npm run dev             # web on http://localhost:5173, API on :4000
```

`npm run check` runs formatting, lint, types, every test and the build, as CI does. Database
roles, Neon Auth, the cluster, deployment and configuration are covered in
**[docs/operations.md](docs/operations.md)**.

## Repository layout

```text
apps/
  api/            NestJS API: REST, Socket.IO gateway, workers, SQL migrations, integration tests
  web/            React app: live room, organiser console, projector, scorer's pad
packages/
  shared/         Schemas, roles, sport rules, lot ordering and the scoring engine, used by both
e2e/              Playwright browser tests
deploy/           Nginx, Prometheus alert rules and a Grafana dashboard
scripts/          Cluster runner, load tests (Socket.IO and k6) and a scripted demo
docs/             Architecture, features, API reference and operations
```

## Documentation

| Document                             | Contents                                                                      |
| ------------------------------------ | ----------------------------------------------------------------------------- |
| [Architecture](docs/architecture.md) | Requirements, components, data model, bid path, recovery, scaling, trade-offs |
| [Features](docs/features.md)         | Everything the product does, by area and by sport                             |
| [API](docs/api.md)                   | REST endpoints, error model, and the live socket protocol                     |
| [Operations](docs/operations.md)     | Local setup, testing, cluster, deployment, configuration, backups             |

## Data sources

Cricket figures from [Cricsheet](https://cricsheet.org) (Open Data Commons Attribution), player
details from [Wikidata](https://www.wikidata.org) (CC0), and photos linked from
[Wikimedia Commons](https://commons.wikimedia.org), credited per photo in each preset's
`photo-credits.json`. Team and league names and logos belong to their owners.
