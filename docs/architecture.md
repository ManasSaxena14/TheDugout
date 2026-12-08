# Architecture

This document describes how The Dugout is built: the moving parts, how a bid travels through
them, how state survives failures, and the trade-offs behind each choice. For setup and operations
see [operations.md](operations.md); for the HTTP and socket interface see [api.md](api.md).

- [Requirements](#requirements)
- [System overview](#system-overview)
- [Data model](#data-model)
- [The live auction](#the-live-auction)
- [Durability and recovery](#durability-and-recovery)
- [Horizontal scaling](#horizontal-scaling)
- [The client under poor networks](#the-client-under-poor-networks)
- [Tournaments and live scoring](#tournaments-and-live-scoring)
- [Multi-tenancy and security](#multi-tenancy-and-security)
- [AI features with fallbacks](#ai-features-with-fallbacks)
- [Performance](#performance)
- [Failure modes](#failure-modes)
- [Design decisions](#design-decisions)

## Requirements

A live auction is a small, intense distributed systems problem: many people press a button at
the same moment, money moves, and everyone must see the same truth within a fraction of a second.

**Functional**

- Organisers set up a league: teams, purses, squad rules and a player pool (by hand, CSV or preset)
- Team owners bid live from phones; the auctioneer runs the room from a laptop or projector
- Two formats: open ascending bids with a soft close, and sealed bids
- After the auction, the same teams play a league or knockout that the host scores ball by ball
- Five sports share one engine: cricket, football, kabaddi, basketball and wrestling

**Non-functional**

| Property    | Target                                                                                  |
| ----------- | --------------------------------------------------------------------------------------- |
| Correctness | Exactly one winner per bid race; no purse, squad or overseas limit can ever be exceeded |
| Latency     | 99% of bids judged within 50 ms; a bid reaches every screen in well under 100 ms        |
| Durability  | No accepted bid or sale is lost if Redis, a node or a connection fails                  |
| Fairness    | The clock is the server's; a slow phone never wins or loses a lot it should not have    |
| Isolation   | No league can read or change another's data, enforced twice                             |
| Cost        | Runs on free tiers: one web service, a serverless PostgreSQL and a small Redis          |

## System overview

```mermaid
flowchart LR
  subgraph Clients
    P[Phones<br/>team owners]
    L[Laptop<br/>auctioneer]
    J[Projector<br/>view only]
  end

  subgraph Edge
    N[Nginx<br/>least connections]
  end

  subgraph API["API nodes (stateless, any number)"]
    A1[NestJS + Fastify<br/>Socket.IO gateway]
    A2[NestJS + Fastify<br/>Socket.IO gateway]
  end

  subgraph Redis
    R1[(Live state<br/>hashes)]
    R2[(Event streams)]
    R3[(Deadlines<br/>sorted sets)]
    R4[(Broadcast bus<br/>stream adapter)]
  end

  PG[(PostgreSQL<br/>row-level security)]
  NA[Neon Auth<br/>Ed25519 JWTs]
  GQ[Groq<br/>optional]

  P & L & J -- HTTPS + WebSocket --> N
  N --> A1 & A2
  A1 & A2 -- Lua scripts --> R1
  A1 & A2 --> R2 & R3 & R4
  A1 & A2 -- persistence worker --> PG
  A1 & A2 -. verify tokens .-> NA
  A1 & A2 -. insights .-> GQ
```

| Component                  | Responsibility                                                                                                        |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Web (`apps/web`)           | React 19 single-page app. Live room, organiser console, projector view, scorer's pad, share cards                     |
| API (`apps/api`)           | NestJS on Fastify. REST for setup and reports, Socket.IO for the live channel, background workers on every node       |
| Shared (`packages/shared`) | Zod schemas, roles, sport rules, lot ordering and the scoring engine, imported by both the API and the web app        |
| Redis                      | The live auction: current lot, purses, clocks, request cache, event streams, rate limit buckets, cross-node broadcast |
| PostgreSQL                 | The system of record: tenants, auctions, players, an append-only event log, a double-entry purse ledger, tournaments  |
| Neon Auth                  | Sign-up, sign-in and one-time codes. The API only verifies its short-lived tokens against the published keys          |

The API keeps no state of its own between requests. Every node runs the same code, including the
background workers, and coordination happens through Redis primitives that admit exactly one
winner: Lua scripts, consumer groups and sorted-set claims.

### Code layout

```text
apps/api/src
  auctions/       setup, presets, CSV import, purse ledger, reports, team sheets, room links
  live/           bid engine: Lua scripts, gateway, hammer loop, persistence worker, replay, bots
  tournaments/    fixtures, match lifecycle, result checks, standings
  insights/       Groq client and the plain-language fallbacks behind every AI feature
  organizations/  tenants, memberships, invitations
  auth/           Neon token verification, guest sessions
  database/       Drizzle schema, migration runner, transaction helpers with tenant context
  rate-limit/     Redis token bucket shared by every node
  email/          transactional outbox and its worker
  lifecycle/      graceful shutdown and readiness
  metrics/ health/ logging/ audit/ usage/ security/ config/ common/

apps/web/src
  pages/          route components (landing, auth, organisation, auction, room, tournament)
  components/     design-system primitives, room, tournament and setup components
  features/       larger self-contained features
  lib/            API client, live socket client, server clock, scoring view models, share cards

packages/shared/src
  auctions.ts live.ts scoring.ts tournaments.ts squads.ts lot-order.ts roles.ts ...
```

## Data model

```mermaid
erDiagram
  organizations ||--o{ memberships : has
  users ||--o{ memberships : holds
  organizations ||--o{ auctions : runs
  auctions ||--o{ franchises : has
  auctions ||--o{ players : pools
  franchises ||--o{ players : buys
  auctions ||--o{ auction_events : "append-only log"
  auctions ||--o{ auction_snapshots : "replay checkpoints"
  auctions ||--o{ bids : records
  franchises ||--o{ purse_ledger : "double-entry legs"
  franchises ||--o| team_sheets : fields
  auctions ||--o| tournaments : "plays out"
  tournaments ||--o{ matches : schedules
  matches ||--o{ match_events : "ball by ball"
  organizations ||--o{ audit_events : records
  organizations ||--o{ invitations : sends
```

| Table               | Notes                                                                                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auction_events`    | Append-only. Unique on `(auction_id, seq)`, so a replayed write is a no-op                                                                          |
| `auction_snapshots` | A folded state every N events, so replay starts close to the end                                                                                    |
| `purse_ledger`      | Double-entry: holds, releases and settlements. A deferred trigger rejects unbalanced transactions and overdrafts; rows cannot be updated or deleted |
| `match_events`      | Event-sourced scoring with an expected sequence number per write, and undo as an event                                                              |
| `email_outbox`      | Written in the same transaction as the change that needs the email                                                                                  |
| `usage_events`      | Monthly counts kept outside row-level security, with no personal data                                                                               |

Schema changes are hand-written SQL migrations (`apps/api/drizzle`), applied in order by a small
runner and recorded in `drizzle.__drizzle_migrations`.

## The live auction

### Where live state lives

A running auction lives in Redis, not PostgreSQL. Every key for one auction shares a hash tag, so
the whole auction maps to one slot and a script can touch all of it atomically.

| Key                 | Type       | Holds                                                                |
| ------------------- | ---------- | -------------------------------------------------------------------- |
| `live:{a}`          | hash       | phase, sequence number, current lot, the rules needed to judge a bid |
| `live:{a}:teams`    | hash       | purse, squad size, overseas count and manager count per team         |
| `live:{a}:events`   | stream     | everything that happened, waiting to be written to PostgreSQL        |
| `live:{a}:req:<id>` | string     | the reply to a bid request, so a retry is answered, not reapplied    |
| `live:{a}:sealed`   | hash       | each team's hidden bid for the open lot                              |
| `live:{a}:proxy`    | hash       | auto-bid ceilings for the open lot                                   |
| `live:deadlines`    | sorted set | auctions by when their open lot closes                               |
| `live:next`         | sorted set | auctions by when their next player comes up                          |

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
  Note over Redis: one atomic step:<br/>cached reply? lot still open? right player?<br/>amount = price + increment? purse, reserve, squad, overseas?<br/>apply, bump seq, extend clock, XADD event
  Redis-->>Node: accepted (seq 42) or a typed rejection
  Node-->>Phone: ack (pending state resolves)
  Node->>Others: live:bid delta via the stream adapter
  Worker->>Redis: XREADGROUP
  Worker->>PG: INSERT event ON CONFLICT DO NOTHING
  Worker->>Redis: XACK + XDEL
```

The bid script is the only place a bid is judged. Because Redis runs scripts one at a time, two
bids sent in the same millisecond are strictly ordered: the second is judged against the price the
first set and is refused with `stale_amount`. Each bid also names the player it is for and the
exact price the bidder saw, so a bid that arrives after the hammer can never land on the next
lot or be charged at a higher price.

Rejections are typed (`stale_amount`, `moved_on`, `insufficient_purse`, `purse_reserve`,
`squad_full`, `manager_only`, `overseas_full`, `no_team`, `closed`, ...), so the client can explain
exactly why a bid did not count. Every bid must leave enough purse to complete the minimum squad
at the lowest base price still in the pool; that floor is stored with the room and refreshed after
each sale and undo. The same checks are exported from the shared package as `bidBlocker`, so the
bid button can name the reason before a bid is sent. The phone shows a
pending state until the server answers; nothing is shown as accepted before it is.

### Clock and hammer

- Lots close on Redis time (`TIME` inside the script), so every node agrees on when a lot ends
- Open format: each bid extends the deadline (soft close). Sealed format: the clock never extends
- Every node runs a hammer loop that polls `live:deadlines`. The close script removes the lot as it
  closes it, so if three nodes try at once, one closes it and two get nothing back
- The next lot is scheduled in `live:next` after the sale moment (`LIVE_SALE_MS`) plus the room's
  break, and claimed by exactly one node the same way
- Clients estimate their offset from the server clock using the fastest of recent round trips, so
  the countdown on a phone matches the server's within a few milliseconds and never jumps backwards

### Formats, auto-bid and bots

Bidding formats sit behind one strategy interface (`live/formats.ts`). Auto-bid stores a ceiling
per team and answers rival bids one increment at a time through the same atomic script as a human
bid. Bots take teams nobody claimed: they value each player from its rating, the purse left and the
slots still to fill, keep enough back to finish the squad, and bid through the same script after a
short delay. There is no second path into the engine for automation.

## Durability and recovery

Redis is fast but treated as disposable. PostgreSQL is the record.

```mermaid
flowchart LR
  S[Lua script] -- XADD --> ST[("live:{a}:events")]
  ST -- XREADGROUP --> W1[worker on node 1]
  ST -- XREADGROUP --> W2[worker on node 2]
  W1 & W2 -- idempotent insert --> LOG[(auction_events)]
  W1 & W2 -- after N failures --> DL[(dead-letter stream)]
  LOG -- every N events --> SNAP[(auction_snapshots)]
  SNAP & LOG -- pure replay --> STATE[rebuilt live state]
```

- **At-least-once delivery, exactly-once effect.** A consumer group hands each entry to one worker;
  entries a crashed worker never acknowledged are claimed again with `XAUTOCLAIM`. The log is unique
  on `(auction_id, seq)` and a sale only settles while the player is still in the right state, so
  a duplicate delivery changes nothing
- **Poison messages** move to a dead-letter stream after `LIVE_MAX_DELIVERIES` attempts instead of
  blocking the rest; the backlog and dead-letter counts are exported as metrics
- **Replay** is a pure function from (snapshot, events) to state, shared by recovery and tests
- **Losing Redis entirely**: on the next request the room is rebuilt from PostgreSQL, comes back
  paused with the price and leader intact, and waits for the auctioneer to confirm
- **Money**: each sale writes balanced ledger legs in the same transaction as the player's status.
  The database refuses an unbalanced or overdrawn transaction, whatever the application does
- **Undo** is itself an event, accepted only if nothing has happened since the call it reverses
- **Reconcile** (`GET …/live/reconcile`) compares the live room, the replayed log and the ledger and
  reports any difference

## Horizontal scaling

```mermaid
flowchart TB
  C1[Phone A] -- WebSocket --> N1
  C2[Phone B] -- WebSocket --> N2
  subgraph Cluster
    N1[Node 1] <-- live:bus stream --> R[(Redis)]
    N2[Node 2] <-- live:bus stream --> R
    N3[Node 3] <-- live:bus stream --> R
  end
```

- Nodes share nothing in memory. Any node can serve any request for any auction
- Room broadcasts travel through the Socket.IO Redis Streams adapter, so a bid accepted on node 1
  reaches a phone connected to node 2. Streams, unlike pub/sub, survive a brief disconnect
- The live channel is WebSocket-only, so a connection stays on one node for its life and the load
  balancer needs no sticky sessions; Nginx balances by least connections because sockets are long-lived
- Graceful shutdown on `SIGTERM`: fail readiness, wait for the load balancer, tell clients to move
  (`live:moving`, with jitter), stop accepting, finish in-flight work, flush pending events, exit.
  A hard deadline ends the process if anything hangs
- Every response carries `X-Served-By`, and every log line the node and request ID

This is tested, not assumed: an integration test runs two nodes in one process (a bid crossing
nodes; a node shutting down mid-lot while the other closes the lot), and CI starts three nodes
behind a real Nginx and stops one under load.

## The client under poor networks

Owners bid from phones on stadium and office Wi-Fi, so the client assumes the network is bad.

| Situation                          | Behaviour                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| No heartbeat reply within 3.5 s    | The link is marked quiet and the bid button is disabled on that screen                  |
| Silent for 8 s                     | The socket is replaced and the room is fetched again                                    |
| Sequence gap in received events    | The client fetches a fresh snapshot instead of guessing                                 |
| Tab or network comes back          | The link is checked at once and the clock offset re-estimated                           |
| Auctioneer's screens all quiet 6 s | Bidding pauses with time kept; it resumes when one returns, or after two minutes        |
| Team owner drops mid-lot           | The lot pauses for them for a bounded time, then carries on without them                |
| Server cold-starting               | Reads are retried through 502–504; writes are never retried; a notice explains the wait |

Nothing is queued while offline: a bid made on a stale screen would be a bid on a price that no
longer exists.

## Tournaments and live scoring

An auction can be followed by a tournament, or a tournament can be created on its own with teams
entered by hand.

- **Fixtures**: round robin by the circle method (one or two legs), straight knockout with byes for
  the top seeds, or a league followed by a top-two or top-four playoff. The draw happens once,
  under a row lock, the first time anyone opens the tournament after the teams are final
- **Scoring is event-sourced** like the auction. Each scorer action is an event with the sequence
  number the scorer saw; a stale write is refused, so two scorers cannot corrupt a match. Undo is an
  event. The same scoring engine (`packages/shared/src/scoring.ts`) runs in the browser for instant
  feedback and on the server as the authority
- **Results are checked against the live score**: a cricket result whose runs disagree with the
  balls recorded is refused
- **Standings** follow each sport's rules: net run rate in cricket, the close-defeat point in
  kabaddi, goal difference in football, and penalty shootouts for level knockout matches
- Followers receive `match:event` notifications on their own Socket.IO room, separate from the
  auction room

## Multi-tenancy and security

| Layer            | Control                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Identity         | Neon Auth issues short-lived Ed25519 JWTs; the API verifies them against the published JWKS and keeps no session                                             |
| Guests           | 12-hour tokens the API signs itself, with an address on a reserved domain that can never receive mail                                                        |
| Authorisation    | Five roles (owner, organiser, auctioneer, team owner, viewer) checked by permission, not by role name                                                        |
| Tenant isolation | Every query runs in a transaction that sets the tenant; PostgreSQL row-level security is forced on every tenant table, so a missing `WHERE` cannot leak data |
| Requests         | Same-origin checks on every state-changing request, strict security headers, validated input (Zod) at every boundary                                         |
| Abuse            | A Redis token bucket shared by all nodes, with a policy per action (guest sessions, room links, invitations, AI calls), and a per-connection limit on bids   |
| Exports          | CSV cells that could run as spreadsheet formulas are escaped                                                                                                 |
| Audit            | Membership and role changes are recorded with actor, target and IP                                                                                           |

The application connects as a role that is subject to row-level security; only migrations and
backups use the owner role.

## AI features with fallbacks

Groq-hosted models write the room's commentary, review each squad after the auction, suggest
squad gaps and turn a sentence ("8 teams, ₹100 Cr purse, 15 second clock") into a filled form.
Every one of these has a deterministic fallback written by the server, and the numbers behind both
are the same: if the key is missing, the model is slow or its answer fails validation, the user
gets the plain version and never an error. The live auction never waits on a model.

## Performance

Measured on one laptop (Apple M3, 8 cores, 8 GB) running the API, PostgreSQL 15, Redis 8 and the
load generator together. The free hosted services are not load tested.

**Bids** (`npm run load:bids -- --clients 100 --lots 5 --seconds 6`): 100 live connections, 8 teams,
everyone bidding as fast as the per-connection limit allows.

| Setup                    | Bid attempts | Accepted/s | Bid judged p50 / p95 / p99 | Bid on every screen p50 / p95 / p99 | Record correct |
| ------------------------ | -----------: | ---------: | -------------------------- | ----------------------------------- | -------------- |
| One node                 |       13,758 |        192 | 1.7 / 20 / 84 ms           | 2.6 / 7.7 / 16 ms                   | Yes            |
| Three nodes behind Nginx |       12,521 |        131 | 3.4 / 112 / 261 ms         | 4.1 / 24 / 61 ms                    | Yes            |

"Record correct" is verified from PostgreSQL after each run: every sequence number once and in
order, bids within a lot strictly rising, and every sale to the last accepted bid at its price.

**Reads** (`npm run load:http -- --rate 800`, k6): live snapshot, auction detail and player list in
a 60/25/15 mix.

| Setup                   | Target rate | Snapshot p95 / p99 | Failed |
| ----------------------- | ----------: | ------------------ | -----: |
| One node, before tuning |       800/s | 907 ms / 1.2 s     |     0% |
| One node, after tuning  |       800/s | 2.4 ms / 42 ms     |     0% |

The first run saturated at about 550 requests a second: every snapshot opened a transaction to
count the players left, and every request another to check membership. The count moved into Redis,
kept exact by the same scripts that close and undo lots, and memberships are reused for three
seconds per node. p95 fell from 907 ms to 2.4 ms at the same load.

Three nodes on one laptop are slower than one, because they share eight cores with everything else
and a broadcast takes an extra hop through the Redis stream. On one machine more nodes add
availability, not capacity.

## Failure modes

Each row is an automated test or CI job.

| Failure                                                | What happens                                                                      |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| Redis loses everything mid-lot                         | Room rebuilt from PostgreSQL, returns paused, auctioneer confirms                 |
| Node crashes after reading an event, before writing it | Another node claims the entry and writes it once                                  |
| An event keeps failing to persist                      | Dead-lettered after N attempts; the rest of the stream carries on                 |
| Node stops mid-lot                                     | Its sockets reconnect elsewhere; another node closes the lot on time              |
| Two bids in the same millisecond                       | One accepted, one refused with `stale_amount`                                     |
| A bid retried after a timeout                          | Answered from the cached reply, never applied twice                               |
| A bid arriving after the hammer                        | Refused with `moved_on`; it cannot land on the next player                        |
| Two scorers on one match                               | The second write carries a stale sequence number and is refused                   |
| Event writer lags behind the unsold round              | Unsold calls older than the round are skipped, so returned players stay available |
| Ledger written incorrectly by a bug                    | PostgreSQL rejects the transaction                                                |

## Design decisions

**Redis Lua for the bid path instead of PostgreSQL row locks.** A bid race is a few hundred
microseconds of contention on one row. Serialising it in a single-threaded script keeps the hot
path in memory and makes the ordering explicit. The cost is that Redis becomes critical state,
which is why every change is also an event persisted to PostgreSQL.

**Event sourcing for auctions and matches.** Both domains are naturally a sequence of facts, need
undo, and must be rebuildable after a crash. Snapshots keep replay short. The cost is two models
(live state and the log) that must agree, which the reconcile check verifies.

**Redis Streams over pub/sub for both the event log and the broadcast bus.** Streams persist,
support consumer groups and can be read again after a disconnect; pub/sub drops messages when
nobody is listening.

**WebSocket-only transport.** Dropping the HTTP long-polling fallback removes the need for sticky
sessions at the load balancer. Every modern phone browser supports WebSockets.

**Row-level security in addition to application checks.** Application checks express intent;
the database guarantees the result. A forgotten filter becomes an empty result instead of a leak.

**A shared package for rules and scoring.** The same validation and scoring code runs in the
browser and on the server, so the client can respond instantly while the server stays the authority,
and the two can never disagree about the rules.

**One deployable on the free tier.** The API serves the built web app from the same origin, so
there is no CORS setup and the socket shares the page's address. The API is bundled with a compile
cache to answer about 0.35 s after process start, which matters when a free instance wakes from sleep.
