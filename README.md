# Live Voting IACC 26'

Live voting for event nights (azan contestants / nasheed teams).
Moderator projector screen with live bar race, audience phones join by QR, admin sets up rounds.

- `server/` Express + Socket.IO (deploy to Render)
- `client/` React + Vite (deploy to Vercel)
- `loadtest/` 450-voter simulation
- `ARCHITECTURE.md` design, state machine, API contract, security model

## 0. Logo, language, theme

- **Logo:** put your image named `lpi.jpg` in the project root, the same folder that contains `client` and `server` (not inside them). In dev (`npm run dev` in `client`) it is served live: drop the file in and refresh, no restart needed. `npm run build` copies it into the site automatically. The terminal prints `[logo] OK: found ...` or `[logo] NOT FOUND` with the folders it searched. It also tolerates `LPI.JPG`, `.jpeg`/`.png` and the Windows double extension `lpi.jpg.jpg`.
  - Logo missing? 1) open `http://localhost:5173/lpi.jpg` directly: if you see the image the file is fine; 2) Windows hides extensions, so check the file is not really `lpi.jpg.jpg` (View > File name extensions); 3) for Vercel, also copy `lpi.jpg` into `client/public/` and commit it (git must contain the file; check `.gitignore` does not exclude images); 4) hard refresh (Ctrl+Shift+R).
- **Opening cutscene:** when the moderator opens voting, every phone plays a theatre-curtain intro (about 7 seconds) with "Selamat Datang ke Ruang Undian IACC 26'", then the candidates appear. There is a Skip button, it plays once per round per phone, and phones with "reduce motion" get a short fade instead. The countdown keeps running underneath, so it costs the audience a few seconds at most.
- **Language:** BM / EN switch on every screen (moderator: bar at the bottom, or press **L**). The admin screen is BM only.
- **Registration form:** name, student ID and **Fakulti** (all required). Fakulti is in the voters CSV export.
- **Fonts:** Times New Roman everywhere (a system font; Android phones without it fall back to a similar serif). The bismillah line uses the Amiri font from Google Fonts, falling back to a system Arabic font if offline.

## 1. Try it on your laptop in 2 minutes (no Supabase needed)

```bash
cd server
cp .env.example .env
```
Edit `server/.env`: set `DATA_BACKEND=memory`, and give `JWT_SECRET` (any 32+ chars), `ADMIN_PASSWORD`, `MOD_PASSWORD`.

```bash
npm install
npm run dev            # http://localhost:4000/api/health
```
New terminal:
```bash
cd client
npm install
npm run dev            # http://localhost:5173
```
Open `http://localhost:5173/login?next=/admin`, create a round, add 2+ candidates, press **Buka ke lobi**, then open `/mod` in another tab and `/join?c=KOD` on your phone (same WiFi: use `npm run dev -- --host`).
Memory mode forgets everything when the server stops. That is expected.

## 2. Supabase

1. Create a project (region Singapore).
2. **SQL Editor** > run `server/sql/schema.sql`. If you already ran another schema and the server complains at boot, run `server/sql/reset.sql` then `schema.sql` (only safe before there is real data).
3. **Storage** > new **public** bucket named `candidate-photos`.
4. **Project Settings > API**: copy *Project URL* and the **secret / service_role** key. The key goes only in `server/.env` and Render. Never in the client, never in Git.
5. In `server/.env` set `DATA_BACKEND=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`.
6. Smoke test: `cd server && npm run seed`. Seeing "created ..." twice and the rows in Table Editor means the database, schema and key all work. Any mismatch is printed in plain words.

## 3. Render (backend)

- New Web Service from the repo, **Root Directory** `server`
- **Build Command:** `npm install --include=dev && npm run build`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- Region Singapore, same as Supabase

Environment variables:

| Key | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `DATA_BACKEND` | `supabase` |
| `SUPABASE_URL` | from Supabase |
| `SUPABASE_SERVICE_KEY` | secret key from Supabase |
| `SUPABASE_BUCKET` | `candidate-photos` |
| `JWT_SECRET` | `openssl rand -hex 32` |
| `ADMIN_PASSWORD` / `MOD_PASSWORD` | long and different from each other |
| `IP_SALT` | any random string |
| `CLIENT_ORIGIN` | your Vercel URL, no trailing slash (comma separate for several) |
| `TURNSTILE_ENABLED` / `TURNSTILE_SECRET` | `true` + secret once Turnstile is set up |

After deploy open `https://YOUR-APP.onrender.com/api/health?deep=1` (checks the database too).
A free instance sleeps after about 15 minutes idle and cold starts take around 30 seconds or more. Keep it awake with an UptimeRobot monitor on `/api/health` (5 min) from 2 days before the event until it ends, or use a paid instance for that month.

### Check client IPs on Render (important, 1 minute)
Open `https://YOUR-APP.onrender.com/api/whoami` from two different phones on mobile data. The `ip` must differ. If both show the same address, set `TRUST_PROXY=2` and test again. Per-IP limits only apply to unauthenticated traffic and are generous, but this is how you confirm it.

## 4. Vercel (frontend)

- Import the repo, **Root Directory** `client`, framework Vite
- `VITE_API_URL` = your Render URL (no trailing slash)
- `VITE_TURNSTILE_SITEKEY` = Turnstile site key (empty = no captcha)
- Then put the Vercel URL into Render's `CLIENT_ORIGIN` and redeploy Render.

## 5. Cloudflare Turnstile (optional but recommended)

Turnstile > Add site > your Vercel domain. Site key goes to Vercel, secret key to Render, set `TURNSTILE_ENABLED=true`. Test registration from a phone before the event.

## 6. Tests

```bash
cd server && npm test                 # 40 tests
cd client && npm run build            # typecheck + production build

# full simulation (server with DATA_BACKEND=memory and RATE_LIMIT_ENABLED=false)
cd loadtest && npm install
ADMIN_PASSWORD=... MOD_PASSWORD=... VOTERS=450 npm start
```
Do not run the load test against the real event database. Run it against a throw-away deployment or local memory mode.

## 7. Event day

Moderator laptop (Chrome, fullscreen `F11`, zoom 100%) at `/mod`. Hotkeys: **O** open, **C** close, **R** reveal (Enter confirms), **P** replay, **L** language, **Esc** hides the reveal overlay. The control bar sits in its own row at the bottom and fades after 3 seconds (it never covers candidates); move the mouse to show it. All candidates are shown in one frame without scrolling: one column up to 8 candidates, two columns beyond that (tested up to 16, readable to about 20).

Flow: Admin creates the round and candidates (with photos) > Moderator opens the lobby > audience scans > **O** > **C** (or the timer ends) > **R**.

Before the event:
- [ ] Health check OK, UptimeRobot running
- [ ] Real candidates and photos entered, a rehearsal round run with friends on mobile data
- [ ] Rehearsal round **reset** (admin > Reset) or deleted
- [ ] Laptop charged, hotspot as backup connection, moderator already logged in
- [ ] Plan B ready (a Google Form with the same candidates)

After the event: export results CSV, then admin > "Padam data penonton" to purge personal data.

## 8. Limits to know about

- Open registration cannot guarantee one real person = one vote (a person can use another name and id). Turnstile, id/name matching, the voter cap and the join code make it harder, not impossible.
- Results are only as live as the moderator's connection. If the projector laptop drops, refresh `/mod`; state is rebuilt from the database.
