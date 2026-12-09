/**
 * Simulates a full voting round and checks the invariants that matter.
 *
 *   BASE=http://localhost:4000 ADMIN_PASSWORD=... MOD_PASSWORD=... VOTERS=450 npm start
 *
 * The server must run with RATE_LIMIT_ENABLED=false for this test, because every simulated
 * phone shares ONE IP and would trip the per-IP ceilings (real phones have their own IPs).
 * Run it against a throw-away round: it creates its own round and wipes it at the end (reset).
 */
import { io } from "socket.io-client";

const BASE = (process.env.BASE ?? "http://localhost:4000").replace(/\/+$/, "");
const N = Number(process.env.VOTERS ?? 450);
const BURST_MS = Number(process.env.BURST_MS ?? 20000);
const CANDIDATES = Number(process.env.CANDIDATES ?? 8);
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "admin123";
const MOD_PASSWORD = process.env.MOD_PASSWORD ?? "mod123";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};
const stats = (name, arr) =>
  console.log(
    `  ${name.padEnd(26)} n=${String(arr.length).padStart(3)}  p50=${pct(arr, 50).toFixed(0)}ms  p95=${pct(arr, 95).toFixed(0)}ms  max=${Math.max(0, ...arr).toFixed(0)}ms`,
  );

async function call(path, { method = "GET", token, body } = {}) {
  const t0 = now();
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    return { status: 0, ms: now() - t0, json: { error: { message: e.message } } };
  }
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, ms: now() - t0, json };
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}

const failures = [];
const check = (ok, msg) => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) failures.push(msg);
};

console.log(`\nLoad test: ${N} voters, ${CANDIDATES} candidates, vote burst over ${BURST_MS / 1000}s -> ${BASE}\n`);

const health = await call("/api/health");
if (health.status !== 200) {
  console.error("Server not reachable:", health.status, health.json);
  process.exit(2);
}

const admin = (await call("/api/auth/login", { method: "POST", body: { role: "admin", password: ADMIN_PASSWORD } })).json?.token;
const mod = (await call("/api/auth/login", { method: "POST", body: { role: "mod", password: MOD_PASSWORD } })).json?.token;
if (!admin || !mod) {
  console.error("Login failed. Set ADMIN_PASSWORD and MOD_PASSWORD.");
  process.exit(2);
}

// 1) set up a round
const round = (await call("/api/admin/rounds", { method: "POST", token: admin, body: { title: `LOADTEST ${new Date().toISOString()}`, category: "azan", durationSeconds: 600 } })).json.round;
const cands = [];
for (let i = 0; i < CANDIDATES; i++) {
  cands.push((await call(`/api/admin/rounds/${round.id}/candidates`, { method: "POST", token: admin, body: { name: `Calon ${i + 1}` } })).json.candidate);
}
const lobby = await call(`/api/mod/rounds/${round.id}/lobby`, { method: "POST", token: mod, body: {} });
if (lobby.status !== 200) {
  console.error("Could not open lobby (another round active?):", lobby.json);
  process.exit(2);
}
const joinCode = lobby.json.joinCode;

// 2) registration burst
console.log("1. Registration");
const t0 = now();
const regs = await pool([...Array(N).keys()], 100, async (i) =>
  call("/api/voter/register", { method: "POST", body: { joinCode, fullName: `Peserta Ujian ${i}`, studentId: `LT${100000 + i}`, faculty: "Fakulti Ujian" } }),
);
const regOk = regs.filter((r) => r.status === 200);
console.log(`  ${regOk.length}/${N} registered in ${((now() - t0) / 1000).toFixed(1)}s`);
stats("register latency", regs.map((r) => r.ms));
check(regOk.length === N, "all voters registered");
const voters = regOk.map((r, i) => ({ i, token: r.json.token, candidate: cands[i % cands.length].id }));

// 3) sockets
console.log("\n2. Sockets");
const sockets = [];
const openedAt = new Array(voters.length).fill(null);
let sockErrors = 0;
await pool(voters, 150, (v) =>
  new Promise((resolve) => {
    const s = io(BASE, { auth: { token: v.token }, transports: ["websocket"], reconnection: false, timeout: 15000 });
    s.on("connect", () => resolve());
    s.on("connect_error", () => {
      sockErrors++;
      resolve();
    });
    s.on("round:state", (p) => {
      if (p.status === "open" && openedAt[v.i] === null) openedAt[v.i] = now();
    });
    sockets.push(s);
  }),
);
const connected = sockets.filter((s) => s.connected).length;
console.log(`  ${connected}/${N} connected (${sockErrors} errors)`);
check(connected === N, "all sockets connected");

const modSock = io(BASE, { auth: { token: mod }, transports: ["websocket"], reconnection: false });
let tallyEvents = 0;
let lastTally = null;
modSock.on("tally", (p) => {
  tallyEvents++;
  lastTally = p;
});
await sleep(500);

// 4) open + burst
console.log("\n3. Voting burst");
const tOpen = now();
await call(`/api/mod/rounds/${round.id}/open`, { method: "POST", token: mod, body: {} });
await sleep(1500);
const fan = openedAt.filter(Boolean).map((t) => t - tOpen);
stats("open -> phone notified", fan);
check(fan.length >= N * 0.99, `>=99% of phones were told voting opened (${fan.length}/${N})`);

const results = await pool(voters, N, async (v) => {
  await sleep(Math.random() * BURST_MS);
  return { v, ...(await call("/api/vote", { method: "POST", token: v.token, body: { candidateId: v.candidate } })) };
});
const accepted = results.filter((r) => r.status === 200);
stats("vote latency (accepted)", accepted.map((r) => r.ms));
const byStatus = {};
for (const r of results) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
console.log("  status codes:", byStatus);
check(accepted.length === N, `all ${N} first votes accepted`);
check(pct(accepted.map((r) => r.ms), 95) < 1500, "p95 vote latency < 1500 ms");

// 5) duplicate attempts
console.log("\n4. Double-vote attempts (every voter votes again, concurrently x3)");
const dup = await pool(voters, N, async (v) => Promise.all([0, 1, 2].map(() => call("/api/vote", { method: "POST", token: v.token, body: { candidateId: cands[(v.i + 1) % cands.length].id } }))));
const dupAll = dup.flat();
check(dupAll.every((r) => r.status === 409), `all ${dupAll.length} duplicate attempts rejected with 409`);

// 6) close + late votes
console.log("\n5. Close");
const late = voters.slice(0, 50);
const tClose = now();
const closeRes = await call(`/api/mod/rounds/${round.id}/close`, { method: "POST", token: mod });
console.log(`  close request took ${closeRes.ms.toFixed(0)}ms (status ${closeRes.status})`);
const lateRes = await Promise.all(late.map((v) => call("/api/vote", { method: "POST", token: v.token, body: { candidateId: v.candidate } })));
check(lateRes.every((r) => r.status === 403 || r.status === 409), "no vote accepted after close");
await sleep(800);
const closedSeen = sockets.filter((s) => s.connected).length;
check(closeRes.status === 200, "close succeeded");

// 7) verify tallies against the database export
console.log("\n6. Integrity");
const tally = (await call(`/api/mod/rounds/${round.id}/tally`, { token: mod })).json;
const sum = Object.values(tally.counts).reduce((a, b) => a + b, 0);
console.log(`  server tally total=${tally.total} sum=${sum}, joined=${tally.joined}, mod tally events during burst=${tallyEvents}`);
check(tally.total === accepted.length && sum === accepted.length, "tally equals number of accepted votes");
check(tally.joined === N, "joined counter equals registrations");
const expected = {};
for (const v of voters) expected[v.candidate] = (expected[v.candidate] ?? 0) + 1;
check(cands.every((c) => (tally.counts[c.id] ?? 0) === (expected[c.id] ?? 0)), "per-candidate counts match what each phone voted for");
const csv = await fetch(`${BASE}/api/admin/rounds/${round.id}/export?type=results`, { headers: { Authorization: `Bearer ${admin}` } }).then((r) => r.text());
check(csv.includes(`JUMLAH,${accepted.length}`), "CSV export total matches");
const maxEvents = Math.ceil((BURST_MS + 3000) / 400) + 10;
check(tallyEvents <= maxEvents, `mod received batched tallies (${tallyEvents} events <= ${maxEvents}), not one per vote`);

// 8) clean up
sockets.forEach((s) => s.close());
modSock.close();
const rev = await call(`/api/mod/rounds/${round.id}/reveal`, { method: "POST", token: mod, body: {} });
check(rev.status === 200 && rev.json.reveal.totalVotes === N, "reveal ranking produced");
await call(`/api/admin/rounds/${round.id}/purge`, { method: "POST", token: admin, body: { confirm: "PURGE" } });
await call(`/api/admin/rounds/${round.id}`, { method: "DELETE", token: admin });

console.log(failures.length ? `\nFAILED: ${failures.length} check(s)\n` : "\nALL CHECKS PASSED\n");
process.exit(failures.length ? 1 : 0);
