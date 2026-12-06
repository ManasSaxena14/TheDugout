# API

The API is served under `/api`. Requests and responses are JSON; every input is validated with the
Zod schemas in `packages/shared`, which the web app uses too.

## Conventions

**Authentication.** Send `Authorization: Bearer <token>`, where the token is a Neon Auth JWT or a
guest token from `POST /api/auth/guest`. Health, metrics, the preset list, usage counts, room-link
previews and invitation previews are public.

**Errors** share one shape, and `requestId` matches the `X-Request-ID` header and the server logs:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Check the highlighted fields",
    "fields": { "name": "Choose another name" },
    "requestId": "…"
  }
}
```

| Status | Code                                                    | Meaning                                                                                      |
| -----: | ------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
|    400 | `validation_failed`                                     | Input failed validation; `fields` names each problem                                         |
|    401 | `unauthenticated`, `invalid_token`                      | Missing, expired or invalid token                                                            |
|    403 | `forbidden`, `email_not_verified`, `cross_site_request` | The role does not allow this, the email is unverified, or the request came from another site |
|    404 | `not_found`                                             | Does not exist, or belongs to another league                                                 |
|    409 | `conflict`                                              | Version mismatch, duplicate name, or wrong state                                             |
|    429 | `rate_limited`                                          | The token bucket for this action is empty                                                    |
|    500 | `internal_error`                                        | Unexpected; quote the `requestId`                                                            |

**Concurrency.** Auction edits carry `expectedVersion`; match events carry `expectedSeq`. A stale
value returns 409 rather than overwriting someone else's change.

**Idempotency.** Bids carry a `requestId`; match events carry a `clientId`. Repeating a request
returns the first result.

## REST endpoints

Paths below `…/auctions/:auctionId` are relative to `/api/orgs/:orgId`.

| Area         | Method and path                                                                                                                   |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Health       | `GET /health/live`, `GET /health/ready`                                                                                           |
| Metrics      | `GET /metrics` (Prometheus text; bearer `METRICS_TOKEN` in production)                                                            |
| Account      | `GET /me`, `PATCH /me`, `POST /auth/guest`                                                                                        |
| Leagues      | `GET /orgs`, `POST /orgs`, `GET`/`PATCH`/`DELETE /orgs/:orgId`                                                                    |
| Members      | `GET /orgs/:orgId/members`, `PATCH`/`DELETE …/members/:userId`, `POST …/leave`, `POST …/transfer-ownership`                       |
| Invitations  | `GET`/`POST /orgs/:orgId/invitations`, `DELETE …/invitations/:id`, `POST /invitations/preview`, `POST /invitations/accept`        |
| Audit        | `GET /orgs/:orgId/audit-events`                                                                                                   |
| Presets      | `GET /auction-presets`                                                                                                            |
| Auctions     | `GET`/`POST /orgs/:orgId/auctions`, `GET`/`PATCH`/`DELETE …/auctions/:auctionId`, `POST …/status`                                 |
| Teams        | `POST …/franchises`, `PATCH`/`DELETE …/franchises/:franchiseId`, `POST`/`DELETE …/franchises/:franchiseId/claim`                  |
| Players      | `GET …/players` (keyset pagination), `POST …/players`, `PATCH`/`DELETE …/players/:playerId`, `POST …/players/import` (CSV)        |
| Team sheets  | `GET`/`PUT …/franchises/:franchiseId/sheet`, `GET …/lineups`                                                                      |
| Room links   | `GET /rooms/:code`, `POST /rooms/:code/join`                                                                                      |
| Live control | `GET …/live`, `POST …/live/start`, `settings`, `next`, `sold`, `unsold`, `pause`, `resume`, `undo`, `end`                         |
| Live records | `GET …/live/events?after=<seq>`, `GET …/live/reconcile`                                                                           |
| Reports      | `GET …/report`, `GET …/report.csv`                                                                                                |
| Tournament   | `GET …/tournament`, `POST …/tournament`, `GET`/`PATCH …/tournament/matches/:matchId`, `POST …/tournament/matches/:matchId/events` |
| Insights     | `GET …/review`, `GET …/franchises/:franchiseId/hint`, `POST …/players/import/tidy`, `POST /assist/room`                           |
| Usage        | `GET /usage`                                                                                                                      |

## Live channel

Socket.IO at path `/api/live`, WebSocket transport only. The token goes in the handshake
(`auth: { token }`); joining a room re-checks membership in the database.

**Client to server** (each with an acknowledgement callback)

| Message   | Payload                                                   | Reply                                                 |
| --------- | --------------------------------------------------------- | ----------------------------------------------------- |
| `join`    | `{ auctionId }`                                           | Full snapshot of the room                             |
| `bid`     | `{ auctionId, franchiseId, amount, requestId, playerId }` | `{ ok: true, seq }` or `{ ok: false, code, message }` |
| `autobid` | `{ auctionId, franchiseId, max }` (`null` clears it)      | The ceiling now set, visible only to that team        |
| `beat`    | `{ auctionId }`                                           | Heartbeat; marks the auctioneer or owner as present   |
| `time`    | none                                                      | Server time, for clock offset estimation              |
| `watch`   | `{ auctionId }`                                           | Follow a tournament's scores                          |
| `leave`   | `{ auctionId }`                                           | Stop receiving a room's events                        |

**Server to client**

| Event             | Meaning                                                                        |
| ----------------- | ------------------------------------------------------------------------------ |
| `live:bid`        | A bid was accepted: amount, team and sequence number (a delta, not a snapshot) |
| `live:sealed`     | A sealed bid was placed; carries the count of bidders, never amounts           |
| `live:state`      | The lot opened, closed, paused or resumed                                      |
| `live:result`     | Sold or unsold, with the winning team and price                                |
| `live:commentary` | A line of commentary for the room                                              |
| `live:resync`     | The room was rebuilt on the server; fetch a fresh snapshot                     |
| `live:moving`     | This node is shutting down; reconnect (the client adds jitter)                 |
| `match:event`     | A match score changed: `{ matchId, seq }`                                      |

Every room event carries a sequence number. A client that sees a gap fetches a fresh snapshot
instead of applying events out of order.
