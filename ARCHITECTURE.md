# Live Voting IACC 26': System Design and Architecture

## 1. Problem and constraints

- Live voting for two events on separate nights (azan contestants, nasheed teams). Each voting window is about 30 minutes.
- 150-200 expected voters, hard maximum 450, all on mobile data. Open registration.
- Roles: Audience (phone), Moderator (projector display + controls), Admin (setup).
- Must survive: server restart mid-round, moderator refresh, flaky mobile networks, vote bursts (450 votes in about 20 seconds), bots and spam.
- Hosting: Vercel (client), Render free (server, single instance), Supabase (Postgres + Storage).
- Dependency policy: every package must exist on npm and `npm ci` must succeed from a clean checkout. No decorators, no `reflect-metadata`.

## 2. Architecture overview

```
Audience phones ──HTTPS/WSS──┐
Moderator display ──HTTPS/WSS┼──> Node server (Express + Socket.IO)  ──> Supabase Postgres (source of truth)
Admin browser ──HTTPS────────┘      │  in-memory: active round, counters, timers   └> Supabase Storage (photos)
                                    └ Cloudflare Turnstile (siteverify)
```

Key decisions:

1. **Server is authoritative.** One Node process holds the active round state in memory and writes through to the database. Clients never decide whether a vote is valid.
2. **Commands over REST, events over Socket.IO.** Moderator actions (open, close, reveal) are authenticated REST calls. Socket.IO only pushes state and tallies. Clients cannot send commands over sockets.
3. **Repository pattern.** A `Repo` interface has two implementations: `SupabaseRepo` (production) and `MemoryRepo` (tests, local demo, load test). Selected by `DATA_BACKEND=supabase|memory`. Both enforce the same uniqueness rules, so tests exercise the real invariants.
4. **Counters in memory, database is truth.** Each accepted vote increments an in-memory counter and marks the tally dirty. A broadcaster emits at most every 400 ms. Every 30 s (and at close) counters are reconciled with a database count.
5. **Audience never receives counts.** No bandwagon effect, lower bandwidth.
6. **Time is server time.** Every state event carries `serverTime`; clients compute an offset for countdowns.
7. **Config is read lazily** through `loadConfig()` called from `index.ts` after `dotenv/config`, so no module reads env at import time.

## 3. Round state machine

States: `draft -> lobby -> open -> closed -> revealed`

| From | To | Trigger | Notes |
|---|---|---|---|
| draft | lobby | mod/admin `lobby` | Rejected if another round is in lobby/open/closed |
| lobby | open | mod/admin `open` | Requires at least 2 candidates. Sets `opened_at`, `closes_at = now + duration` |
| open | closed | mod/admin `close` or timer | See close sequence |
| closed | revealed | mod/admin `reveal` | Computes ranking |
| any | lobby | admin `reset` | Wipes votes and voters, typed confirmation |

`extend` (+seconds) is allowed only while `open` and moves `closes_at` and re-arms the timer.

Close sequence (must be in this order):
1. Set in-memory `status = closed` synchronously (new votes are rejected from this instant).
2. Await all in-flight vote inserts (`pending` counter reaches 0).
3. Compute final counts from the database.
4. Persist `status = closed`, `closed_at`.
5. Replace in-memory counters with the final counts and broadcast `round:state` and a final `tally`.

Boot hydration: load the round with status in (lobby, open, closed); load candidates; load counts and voter count from the database; if `open` and `closes_at` passed, run the close sequence; else re-arm the timer.

## 4. Data model

Tables: `rounds`, `candidates`, `voters`, `votes` (see `server/sql/schema.sql`).
- `voters` unique `(round_id, student_id)` where `student_id` is trimmed and uppercased.
- `votes` unique `(round_id, voter_id)` is the hard guarantee against double voting.
- RLS enabled on all tables, no policies. Only the server (service key) accesses data.

## 5. Server module layout

```
server/src/
  index.ts                  boot: dotenv, loadConfig, repo, verifySchema, hydrate, listen, graceful shutdown
  config.ts                 zod-validated env, loadConfig() (never reads env at import time)
  domain/types.ts           Round, Candidate, Voter, Vote, DTOs, socket payloads
  domain/errors.ts          AppError(code, status, BM message), UniqueViolation
  repo/Repo.ts              storage interface (+ optional verifySchema)
  repo/memoryRepo.ts        in-memory implementation (tests, demo, load test) with simulated latency
  repo/supabaseRepo.ts      supabase-js implementation, timestamps normalised to ISO ms
  repo/index.ts             createRepo(config)
  services/roundService.ts  state machine, hydration, timers, counters, tally batching, castVote
  services/voterService.ts  idempotent register, MAX_VOTERS cap
  realtime/socket.ts        Socket.IO: auth, rooms, one-socket-per-voter, bus -> rooms
  http/app.ts               express app factory createApp(deps)
  http/middleware.ts        JWT sign/verify, authenticate(roles), zod parse, wrap, limiters, error handler
  http/routes/{public,voter,mod,admin}.ts
  util/misc.ts              join code, normalisers, hashing, CSV, image magic bytes, Turnstile verify
server/sql/schema.sql       tables, constraints, RLS (safe to re-run)
server/sql/reset.sql        drops the four tables (before the event only)
server/scripts/seed.ts      two sample rounds
server/tests/*.test.ts      vitest + supertest + socket.io-client on MemoryRepo
loadtest/loadtest.mjs       450-voter end-to-end simulation with integrity checks
```

`createApp(deps)` takes `{config, repo, rounds, voters}`, so tests build an isolated app on `MemoryRepo`.
Voting is a method of `RoundService` (`castVote`) because it must share the in-flight counter with the close sequence.

## 6. REST contract

Error format for every non-2xx: `{ "error": { "code": string, "message": string } }`.
Codes: `VALIDATION` 400, `INVALID_JOIN_CODE` 400, `TURNSTILE_FAILED` 400, `UNAUTHORIZED` 401, `FORBIDDEN` 403, `ROUND_NOT_OPEN` 403, `NOT_FOUND` 404, `ALREADY_VOTED` 409, `CONFLICT` 409, `ID_TAKEN` 409, `INVALID_TRANSITION` 409, `REGISTRATION_CLOSED` 403, `RATE_LIMITED` 429 (with `Retry-After` header), `INTERNAL` 500.

DTOs:
- `RoundDTO`: `{id, title, category: "azan"|"nasheed", status, durationSeconds, closesAt: string|null, serverTime: string}`
- `CandidateDTO`: `{id, name, subtitle: string|null, photoUrl: string|null, sortOrder}`

Public
- `GET /api/health` -> `{ok:true,time}`
- `GET /api/rounds/active` -> `{round: RoundDTO|null}` (no candidates, no join code)

Auth
- `POST /api/auth/login {role:"mod"|"admin", password}` -> `{token, role}`. Staff JWT 12h.

Voter (voter JWT in `Authorization: Bearer`)
- `POST /api/voter/register {joinCode, fullName, studentId, faculty, turnstileToken?}` -> `{token, round: RoundDTO, hasVoted: boolean}`. Idempotent per `(round, studentId)`: the same id with the same name (case-insensitive) returns a fresh token for the existing voter; the same id with a different name is rejected `409 ID_TAKEN` so a stranger cannot take over an id. `faculty` (2 to 80 characters) is required and stored in the voter row's `extra` JSON as `fakulti` (no schema change); it appears in the voters CSV. New registrations stop at `MAX_VOTERS` (default 700).
- `GET /api/voter/me` -> `{round: RoundDTO, hasVoted, votedCandidateName: string|null, candidates: CandidateDTO[]}`. `candidates` is non-empty during `lobby` and `open` (lobby lets phones preload photos; the vote form only appears when `open`). Never contains counts or the join code.
- `POST /api/vote {candidateId}` -> `{ok:true, candidateName}`; `403 ROUND_NOT_OPEN`, `409 ALREADY_VOTED`, `400 VALIDATION` (candidate not in round).

Mod (mod or admin JWT)
- `GET /api/mod/round` -> `{round: RoundDTO, joinCode, candidates: CandidateDTO[], counts: Record<candidateId,number>, total, joined}` for the active round (or the most recent revealed round).
- `GET /api/mod/rounds` lists rounds (id, title, category, status) so the projector can open a draft into the lobby.
- `POST /api/mod/rounds/:id/lobby`, `/open {durationSeconds?}`, `/close`, `/reveal`, `/extend {seconds}`, `/rotate-code`. Each returns `{round: RoundDTO, joinCode}` (`/reveal` also returns `reveal`). `/replay` re-emits the reveal.
- `GET /api/mod/rounds/:id/tally` -> `{counts,total,joined}`.

Admin (admin JWT)
- `GET/POST /api/admin/rounds`, `PATCH/DELETE /api/admin/rounds/:id` (only while `draft`).
- `GET/POST /api/admin/rounds/:id/candidates`, `PATCH/DELETE /api/admin/candidates/:id`, `PUT /api/admin/rounds/:id/candidates/order {ids:[]}`.
- `POST /api/admin/candidates/:id/photo` multipart `file` (max 1 MB, jpeg/png/webp, magic-byte check). Client resizes to max 800 px webp before upload.
- `GET /api/admin/rounds/:id/export?type=results|voters|audit` CSV (UTF-8 BOM, formula-injection safe). `audit` (voter -> choice) requires `&confirm=audit`.
- Candidates can be edited only while the round is `draft` or `lobby`.
- `POST /api/admin/rounds/:id/reset {confirm: "RESET"}`; `POST /api/admin/rounds/:id/purge {confirm: "PURGE"}`.

## 7. Socket.IO contract

Handshake `auth: {token}`. Invalid token is rejected.
Rooms: voter joins `audience:{roundId}`; mod/admin joins `mod`.
- Server to all (audience and mod): `round:state` `{roundId, status, closesAt, serverTime}`.
- Server to `mod` only: `tally` `{counts, total, joined}` (throttled 400 ms, only when changed).
- Server to `mod` only: `reveal` `{ranking:[{candidateId,name,photoUrl,count,rank}], tieAtTop}`.
- Client to server: nothing is accepted. Unknown events are ignored.
Limits: websocket + polling fallback, `pingInterval 25000`, `pingTimeout 30000`, `maxHttpBufferSize 10240`, max 700 total sockets, max 30 per IP, one socket per voter (new replaces old).
Audience fallback: when disconnected, poll `/api/voter/me` every 4-6 s with random jitter.

## 8. Security and abuse controls

**Design rule learned from the load test:** hundreds of phones can share one public IP (venue WiFi, carrier NAT). Per-IP limits therefore apply only to traffic *without a valid token*; authenticated phones are limited per voter. A first version with per-IP ceilings on votes/sockets blocked legitimate voters in the 450-voter simulation.

| Control | Detail |
|---|---|
| Proxy | `trust proxy = TRUST_PROXY` (default 1) so limits see real client IPs behind Render. Verify with `GET /api/whoami` from two different phones. |
| Vote rule | Server checks `status === open` and `now < closesAt` on every request, from memory |
| Double vote | DB unique `(round_id, voter_id)`; `UniqueViolation` -> 409 |
| Per-voter limits | vote 5/min, /me 40/min (keyed by voter id) |
| Per-IP limits | only for requests without a valid token: global 600/min; register 800/10 min; login 5/15 min (skip successful) |
| Registration cap | `MAX_VOTERS` (default 700) bounds how many voters a bot can create |
| Turnstile | Verified server-side when `TURNSTILE_ENABLED=true` |
| Identity | same id + different name is refused (`ID_TAKEN`) |
| Join code | 6 chars, no ambiguous characters, rotatable, carried by the QR |
| Sockets | JWT handshake, 1 socket per voter (new replaces old), `MAX_SOCKETS` 700, 10 KB payload, >30 events/s disconnects, clients cannot send commands |
| Input | zod on every body; JSON limit 10 KB; upload limit 1 MB + magic-byte check |
| Headers/CORS | helmet; CORS only for `CLIENT_ORIGIN` (comma separated list allowed) |
| Auth | HS256 JWT, role checked per route, timing-safe password compare |
| Privacy | IP stored only as salted SHA-256; moderator never sees who voted for whom; `audit` export is explicit |
| Errors | Malay user-facing messages; no stack traces |

Known limit: with open registration, one person can still vote twice by registering under a different id and name. The controls raise the cost; they cannot make it impossible. A CSV whitelist of allowed ids is the only strong fix and is not implemented.

## 9. Client architecture

```
client/src/
  main.tsx  App.tsx (routes, lazy)
  lib/api.ts          fetch wrapper, typed errors
  lib/socket.ts       socket factory
  lib/serverTime.ts   offset + useCountdown
  lib/session.ts      voter token storage (try/catch localStorage)
  pages/Join.tsx            audience: register
  pages/Vote.tsx            audience: waiting -> vote -> confirm -> success -> closed
  pages/Login.tsx           staff login
  pages/Mod.tsx             projector display + control bar
  pages/Admin.tsx           rounds + candidates
  components/mod/{Lobby,BarRace,Countdown,ControlBar,Reveal}.tsx
  components/audience/{CandidateCard,ConfirmSheet,Waiting,ClosedScreen}.tsx
  components/{QR,Spinner,ErrorBanner}.tsx
```

Routes: `/join?c=CODE` and `/vote` (audience), `/login`, `/mod`, `/admin`.
- Audience bundle is code-split from mod/admin, no heavy libraries on the audience route.
- Audience state is derived from `/api/voter/me` plus `round:state` events; reload always restores the correct screen.
- Mod display: lobby (QR, join code, joined counter), open (countdown + animated bar race with Framer Motion `layout`), closed (frozen), reveal (bottom-up ranking, winner spotlight, confetti, tie support). Floating control bar auto-hides after 3 s; hotkeys O, C, R; reveal needs confirm.
- UI language: Bahasa Melayu. Theme: deep emerald with gold accent.

## 10. Failure modes and handling

| Failure | Handling |
|---|---|
| Server restarts mid-round | Boot hydration from DB; timers re-armed |
| Mod refreshes or opens another laptop | `GET /api/mod/round` plus socket state |
| Vote arrives during close | Rejected after step 1; in-flight inserts awaited in step 2 |
| Phone loses connection | Socket auto-reconnect plus polling fallback; vote request is idempotent via DB uniqueness |
| Render free instance asleep | Keep-alive monitor on `/api/health` 2 days before event |
| Bot spam | Turnstile, per-voter limits, loose per-IP limits (shared carrier NAT) |
| Tie at top | Reveal shows co-winners |

## 11. Performance budget

- 450 register + connect, then 450 votes in 20 s: 0 duplicates, 0 accepted after close, p95 vote latency under 1.5 s on the memory backend (network DB adds latency).
- Mod tally emit at most 2.5 per second regardless of vote rate.
- Audience first-load JS under about 150 KB gzipped.

## 11b. Look and feel (client)

- Theme: green and white, Arabic geometric (8-point star) pattern, arched "mihrab" cards, zellige strip, Times New Roman for all text (Amiri only for the bismillah line). Decorative "garden of paradise" scene (`components/Garden.tsx`): hills, river, fruit trees, palms, flowers, lanterns, birds, butterflies, drifting petals. CSS transform/opacity only.
- Languages: BM (default) and EN, `lib/i18n.tsx`, saved in `localStorage`. API errors are translated by error code on the client; admin screen stays BM (staff only). Moderator hotkey `L` toggles.
- Logo: `lpi.jpg` next to `client/` and `server/`; `client/scripts/find-logo.mjs` locates it (case-insensitive, tolerates extra extensions), `copy-logo.mjs` copies it into `client/public` before `dev`/`build`, and `logo-plugin.ts` serves it live in dev/preview. The `Logo` component retries a failed load a few times. Missing file = no logo, no broken icon.
- Opening cutscene (`Intro.tsx`): on `open` each phone plays theatre curtains (pelmet drops, curtains sway then part, spotlights, gold dust), the welcome message word by word, then fades to the candidates. Once per round per phone (`sessionStorage av_intro_<roundId>`), skippable, timers kept in refs so socket re-renders never restart it.
- Motion: announcement overlay on close, "Undi saya!" badges, tap hints, confetti after voting, live ticker (new votes, milestones, new joiners), +N pops, striped bars, crown on the leader, rotating rays in the reveal. `prefers-reduced-motion` turns it all down.
- Moderator layout is a 4-row grid (header, ticker, bars, control dock). The dock is a reserved row, so controls never cover candidates. Bars are sized from the available height with container units: 1 column up to 8 candidates, 2 columns beyond. Verified with no overlap and no scroll for 4, 12 and 16 candidates at 1920x1080, 1366x768, 1280x720 and 1024x768. Readable up to about 20 candidates.

## 12. Verification performed

- `server`: 40 vitest tests (voting rules, concurrency, close race, restart/hydration, auth/roles, limits, shared-IP behaviour, admin workflow, uploads, sockets).
- `loadtest`: 450 voters, 8 candidates, 20 s burst, 25 ms simulated DB latency: all registered and connected, all phones told "open" in under 50 ms, 450/450 votes accepted (p95 28 ms), 1350 concurrent duplicate attempts all 409, no vote accepted after close, tallies equal accepted votes, CSV matches.
- Browser E2E (Playwright, real built client): admin creates round and uploads photos, moderator QR decoded from a screenshot, 4 phones join and vote, hotkeys, close while a confirm sheet is open, reveal sequence, CSV download, zero console errors.
- Not exercised here: the live Supabase backend (`SupabaseRepo`) and real Cloudflare Turnstile. Mitigation: boot-time `verifySchema()` and `npm run seed` as the smoke test (see README).
