# Multiplayer Mini Auction — architecture, operations and deployment readiness

Status: **deployment option A chosen** (one Worker serves the website from `dist/` and the API under `/api/*`;
see `assets` in `wrangler.jsonc`). The repository holds no account id or secrets: `npx wrangler deploy` uses the
account of whoever is logged in. The site runs in auction-only mode (`src/siteMode.ts`): every address opens the
multiplayer auction and the analysis pages are hidden. Local development is described in
[MULTIPLAYER_LOCAL_DEV.md](MULTIPLAYER_LOCAL_DEV.md).

## 1. What it is

A login-free, 10-player IPL 2027 mini auction inside the existing analysis site:

1. **Lobby** — someone creates a room and shares its 10-character ID; nine others join with a display name.
   Each person gets a private session token (stored only in their browser's `localStorage`).
2. **Lucky numbers** — the original host starts selection; each participant locks one number from 1–10.
3. **Franchise allocation** — after the 10th pick the server shuffles the ten franchises once (crypto RNG);
   franchise = the one behind your number. Everyone sees the same allocation.
4. **Live auction** — all 282 players, set order preserved, shuffled only inside each set. 20 s clock per
   player, reset by every accepted bid; 4 s result pause; official bid increments; server-side checks of
   squad (max 25), overseas (max 8), purse and the ₹30 L reserve per open slot needed to reach 18.
5. **Teams & Playing XI** — dashboards per franchise (R = retained, NEW = bought here); each owner picks up to 11
   players from their own squad (no Impact Player).
6. **Results** — automatic completion after the last player; an immutable, fingerprinted final result;
   filters; full bid history from the server's records; five PDF reports generated in the browser.

## 2. Architecture

```
 Browser (React app, HashRouter)            Cloudflare Worker  "ipl-auction-game"
 ─────────────────────────────────          ──────────────────────────────────────────────
 /#/multiplayer/...                          worker/index.ts   → worker/router.ts
   RoomApi        ── HTTPS /api/rooms… ──▶     validation, per-IP rate limits, same-origin check
   RoomConnection ── WSS  /api/rooms/:id/ws ─▶ RoomDurableObject (one per room, SQLite storage)
   (clock offset from server time)               worker/room.ts        sockets, alarms, storage, broadcast
   reports.ts / pdf.ts (PDFs, client-side)       worker/auctionState.ts pure rules engine (stage functions)
                                                 worker/roomState.ts    stored shape, snapshots, schema upgrade
                                                 shared/*               rules, catalogue, protocol, lifecycle
```

* **Server-authoritative.** Clients send intentions (`bid` with the amount they saw, `select_number`, …). The room
  decides everything: seat ↔ franchise (derived from stored numbers, never from the client), bid validity, prices,
  timing, sold/unsold, completion. A bid whose amount is no longer the next amount is refused, never re-priced.
* **One Durable Object per room** serialises every action for that room, so two simultaneous bids cannot both win.
  WebSockets use the Hibernation API; each socket carries its seat and rate-limit counters in its attachment.
* **Clock.** One Durable Object alarm: the earliest of the lot deadline, the end of the result pause, and the
  room's expiry. If nobody is connected, a running lot is paused and resumes with at least 5 s when someone returns.
  Clients only display `endsAt − (now + serverOffset)`; they never decide an outcome.
* **Atomic commits.** Each change writes the room, newly closed lots (`lot:NNNN`) and, once, the final result in
  one synchronous burst of `put()` calls, which the runtime commits atomically; snapshots go out after that.
* **Dataset pinning.** Clients and server must agree on `DATASET_VERSION` (`ipl2027-282p-183r-…`) and
  `PROTOCOL_VERSION` (2); a mismatch closes the socket with a clear reason (old tab → reload).

## 3. Storage ("database") schema — Durable Object storage, schema version 2

| Key | Written | Content |
|---|---|---|
| `room` | every change | `StoredRoom`: roomId, auctionName, datasetVersion, stage, revision, participants (seat, name, **SHA-256 token hash**, joinedAt), originalHostSeat, selections (seat → number), allocation, allocatedAt, auction (order, lot, teams, results, unsold, timing), completedAt, lastActivityAt |
| `lot:0000` … `lot:0281` | when each player closes | `HistoryLot`: index, playerId, basePriceLakh, openedAt, every accepted bid (franchise, amount, time), outcome, franchise, priceLakh, reason (`timer` / `host` / `no-eligible-bidder`), resolvedAt |
| `final` | once, at completion (never overwritten) | `FinalResult`: roomId, auctionName, datasetVersion, completedAt, teams (owner, purse, spent, squad, overseas, purchases), unsold, counts, FNV-1a `fingerprint` |

Rooms stored by an older build (schema 1) are upgraded on load (`loadStoredRoom`). Money is integer lakh everywhere.

**D1 is not used.** Every query the product needs is per room, and the room's Durable Object already holds its
complete, immutable record. D1 would add a second source of truth and a cross-store consistency problem without a
feature that needs it. If cross-room reporting is wanted later, the `final` record is the natural thing to export.

## 4. HTTP API

All responses are JSON with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`.
Requests carrying an `Origin` from another host are refused (403). Bodies are limited to 2 KiB.

| Method & path | Body / headers | Success | Errors |
|---|---|---|---|
| `POST /api/rooms` | `{ auctionName, participantName }` | 201 `{ roomId, token, seat: 1 }` | 400, 413, 429 |
| `GET /api/rooms/:id` | — | 200 `{ roomId, auctionName, stage, seatsTaken, capacity, joinable }` | 404, 429 |
| `POST /api/rooms/:id/join` | `{ participantName }` | 201 `{ roomId, token, seat }` | 404, 409 `ROOM_FULL` / `ROOM_NOT_JOINABLE` / `NAME_TAKEN`, 429 |
| `GET /api/rooms/:id/history` | `Authorization: Bearer <token>` | 200 `{ roomId, stage, lots: HistoryLot[], final }` | 401 (missing, invalid or other room's token), 429 |
| `GET /api/rooms/:id/ws` | WebSocket upgrade | 101 | 404, 426, 429 (room socket cap) |

Errors: `{ "error": { "code": "<ErrorCode>", "message": "…" } }`. Tokens never appear in URLs.

## 5. WebSocket protocol (version 2)

The first frame must be `hello`; until then nothing is sent to the socket. Every client frame may carry a
`requestId`, echoed in the `ack` or `error` reply.

| Client → server | Fields | Who / when |
|---|---|---|
| `hello` | token, protocolVersion, datasetVersion | first frame |
| `ping` | — | any time (server replies `pong` with `serverNow`) |
| `start_selection` | — | original host, waiting room with 10 seated |
| `select_number` | number 1–10 | each participant once, during selection |
| `start_auction` | — | current host, after allocation |
| `bid` | playerId, amountLakh (= the displayed next bid) | franchise owners, open lot |
| `advance` | playerId | current host: pass a player with no bids, or skip the result pause |
| `set_playing_xi` | playerIds (≤ 11, own squad) | franchise owner, auction or completed |

Server → client: `welcome`, `snapshot` (full `RoomSnapshot` after every change: participants without tokens,
allocation, franchises with purses/purchases/XI, current lot with the latest 12 bids, latest 8 results, unsold list,
progress), `ack`, `error { code, message, requestId? }`, `pong { serverNow }`.

Close codes: 1008 policy (too many invalid messages), 4401 unauthenticated, 4409 opened in another tab,
4426 version mismatch, 4404 room gone.

## 6. Configuration and environment variables

`wrangler.jsonc` (complete; no account id, routes or remote resources):

* `durable_objects.bindings`: `ROOMS` → `RoomDurableObject`; `migrations`: `v1` with `new_sqlite_classes`
  (SQLite-backed Durable Objects, available on the Workers Free plan).
* `ratelimits`: `CREATE_LIMITER` (10 room creations / 60 s per client IP) and `ROOM_LIMITER` (60 reads, joins and
  history requests / 60 s per client IP). `namespace_id` values are numbers we chose, not account resources.
* `compatibility_date` 2026-12-01, `send_metrics: false`, local `dev` settings.

Environment variables: **none are required in production, and there are no secrets.** The only variables the code
reads are test-only clock overrides; production must **not** set them:

| Variable | Range | Purpose |
|---|---|---|
| `DEV_LOT_TIMER_MS` | 200–20000 | shorter player clock (tests / local simulation) |
| `DEV_RESULT_PAUSE_MS` | 0–4000 | shorter result pause |
| `DEV_RESUME_GRACE_MS` | 0–5000 | shorter resume grace after an empty room |

Out-of-range values are ignored; none can make the clock longer than the rules.

## 7. Security review (Stage 8)

What is enforced, and where it is tested:

| Area | Control | Tests |
|---|---|---|
| Identity | 256-bit random session token per seat; only its SHA-256 hash is stored; never in URLs, snapshots, history or logs | `worker/test/rooms.test.ts`, `auction.test.ts` (history must not contain the token) |
| Authority | seat from the authenticated socket; franchise derived from stored numbers; host checks per action; unknown fields rejected (e.g. a client-sent `franchise`) | `worker/auctionState.test.ts`, `worker/test/auction.test.ts`, `tests/multiplayer/fullJourney.test.ts` |
| Money & squads | exact next-bid amount, purse, reserve, squad and overseas limits re-checked at sale (`applyPurchase` throws on an impossible purchase) | `shared/rules.test.ts`, full 282-lot engine run with invariants after every lot |
| Concurrency | one Durable Object per room; synchronous state swap before any await | simultaneous-bid tests (2 bidders, and all 10 at once) |
| Abuse | message ≤ 4096 chars; 120 messages / 10 s per socket; 5 invalid messages close the socket; ≤ 40 sockets and ≤ 10 unauthenticated sockets per room; HTTP body ≤ 2 KiB; per-IP HTTP rate limits | `rooms.test.ts`, `auction.test.ts` (rate limit), `rateLimit.test.ts` |
| Browser | same-origin check on every API call including the WebSocket upgrade (blocks cross-site WebSocket hijacking); React escaping for names; PDF text escaped | `rooms.test.ts`, `pdf.test.ts` |
| Retention | abandoned rooms deleted after 7 / 30 / 90 days (pre-auction / auction / completed) and only when no socket is open; any activity extends | `auctionState.test.ts` (policy) |

**Known limitations (honest list):**

1. **No accounts by design.** Whoever holds a seat's token *is* that participant. If someone copies another
   person's token (shared computer, browser extension, malware), they can act for that seat. There is no recovery
   for a lost token (cleared browser data): that seat can no longer be used from a new browser.
2. **Room IDs are capabilities.** Anyone with a room ID can read the room summary and, while seats are free, join.
   Room IDs are random (10 characters, ~50 bits), not guessable in practice, but they should be shared privately.
3. **Rate limits are approximate.** Cloudflare's rate-limit binding is per location and eventually consistent; a
   distributed attacker with many IPs can still create many rooms (each idle room costs only storage and is removed
   after 7 days). Users behind one shared IP (a campus network) share the budget: 10 room creations a minute.
4. **The final fingerprint detects accidental change, not tampering.** It is not a signature; anyone with the
   Cloudflare account could change stored data.
5. **The host is trusted with pace, not outcomes.** The host can pass players that have no bids (they go unsold)
   and skip result pauses; the host cannot cancel bids, change prices or pick franchises.
6. **Retained players' roles and nationalities** are not in the official retention list and are shown as
   "Not listed" (never invented).
7. **Room expiry deletion** is unit-tested through the policy function and the alarm code path; there is no
   automated test that waits 7 days on a real Durable Object.
8. **Privacy.** Display names are visible to the other nine participants and in PDFs; nothing else is collected.
   Cloudflare sees client IPs (used only as rate-limit keys, never stored or logged by this code).

## 8. Test, reliability and performance summary

* `npm test` — unit, engine, end-to-end (real Worker + Durable Objects in `workerd`), React screens (happy-dom),
  PDFs, the full 20-step journey, reliability and rate limits. No Cloudflare credentials needed.
* Reliability: all ten clients bidding at once keep one strictly increasing price; the Worker restarting mid-lot —
  every client reconnects by itself and allocation, lot, bids and purses are unchanged; empty-room pause/resume;
  restart persistence of the whole auction.
* Performance (local `workerd`, 10 clients, Windows laptop): accepted-bid round trip p50 ≈ 10 ms, p95 ≈ 22 ms;
  all ten clients updated in the same time; snapshot ≈ 4 KiB. Production adds network latency between each
  browser and Cloudflare. Durable Object request and storage usage per auction was not measured against Cloudflare
  billing; check the current Workers Free plan quotas before a public launch.

## 9. Deployment options (option A chosen)

The client calls `/api/…` on **its own origin**, and the Worker refuses cross-origin browser requests. So the site and
the Worker must share an origin. Options:

| Option | How | Notes |
|---|---|---|
| **A. One Worker serves both (recommended)** | add Workers Static Assets to `wrangler.jsonc`: `"assets": { "directory": "./dist", "run_worker_first": ["/api/*"] }`, then `npm run build` and `wrangler deploy` | free; one URL (`*.workers.dev` or a custom domain); the analysis site works unchanged (hash routes) |
| B. Keep the current static host and add a Worker route on the same custom domain | DNS on Cloudflare, route `example.com/api/*` → Worker | needs a domain on Cloudflare |
| C. Separate origins | would require relaxing the same-origin check and adding CORS | not recommended (weakens CSWSH protection) |

## 10. Deployment checklist (do not run without explicit authorization)

1. `git checkout main && git pull`; confirm the commit to deploy.
2. From `C:\…` (uppercase drive): `npm ci`, `npm test`, `npm run typecheck:shared`, `npm run typecheck:worker`,
   `npm run typecheck:multiplayer`, `npm run build`, `npm run validate`, `npm run lint`.
3. Option A is configured (`assets` block in `wrangler.jsonc`); `npm run build` must run before deploying.
4. Confirm `wrangler.jsonc` has **no** `vars` / `DEV_*` entries and no secrets; `npx wrangler deploy --dry-run`
   (no account access needed) to see the bundle and bindings.
5. `npx wrangler login` (interactive, by the account owner), then `npx wrangler deploy`.
6. Smoke test on the deployed URL: create a room, join from a second browser profile, open the history endpoint
   without a token (expect 401), check the analysis pages.
7. Record the deployed version id (`npx wrangler deployments list`).

## 11. Rollback

* **Code:** `npx wrangler rollback <previous-version-id>` (or from the dashboard). Durable Object data is not
  touched by a rollback.
* **Compatibility:** a rollback to a build with an older `PROTOCOL_VERSION` makes open tabs reconnect and show
  "reload"; rooms stored with schema 2 cannot be read by a schema-1 build — roll back only to a build of this branch
  or later, or accept that in-progress rooms will not load until you roll forward again.
* **Never** delete the `RoomDurableObject` class or change its migration tag; that deletes every room.
* The analysis site is static: re-deploy the previous `dist/` if needed.
