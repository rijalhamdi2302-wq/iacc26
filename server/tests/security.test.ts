import request from "supertest";
import { describe, expect, it } from "vitest";
import { bearer, lobbyRound, login, makeEnv, registerVoter, seedRound, vote } from "./helpers.js";

describe("authentication and roles", () => {
  it("rejects missing, garbage and wrongly signed tokens with 401", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    await env.rounds.open(round.id);

    expect((await request(env.app).post("/api/vote").send({ candidateId: candidates[0]!.id })).status).toBe(401);
    expect((await vote(env, "garbage", candidates[0]!.id)).status).toBe(401);

    const { default: jwt } = await import("jsonwebtoken");
    const forged = jwt.sign({ role: "admin" }, "some-other-secret-some-other-secret");
    expect((await request(env.app).get("/api/admin/rounds").set(bearer(forged))).status).toBe(401);
    const unsignedLike = jwt.sign({ role: "voter", voterId: "x", roundId: round.id }, "wrong-secret-wrong-secret-1234");
    expect((await vote(env, unsignedLike, candidates[0]!.id)).status).toBe(401);
  });

  it("enforces roles: voter < mod < admin", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    const voter = await registerVoter(env, round.joinCode, 1);
    const mod = await login(env.app, "mod");
    const admin = await login(env.app, "admin");

    expect((await request(env.app).get("/api/mod/round").set(bearer(voter.token))).status).toBe(403);
    expect((await request(env.app).post(`/api/mod/rounds/${round.id}/open`).set(bearer(voter.token))).status).toBe(403);
    expect((await request(env.app).get("/api/admin/rounds").set(bearer(mod))).status).toBe(403);
    expect((await request(env.app).get("/api/admin/rounds").set(bearer(admin))).status).toBe(200);
    expect((await request(env.app).get("/api/mod/round").set(bearer(admin))).status).toBe(200);
    expect((await request(env.app).get("/api/voter/me").set(bearer(mod))).status).toBe(403);
  });

  it("login: wrong password is 401, correct one returns a token", async () => {
    const env = makeEnv();
    const bad = await request(env.app).post("/api/auth/login").send({ role: "admin", password: "nope" });
    expect(bad.status).toBe(401);
    const adminWithModPw = await request(env.app).post("/api/auth/login").send({ role: "admin", password: "modpw" });
    expect(adminWithModPw.status).toBe(401);
    const ok = await request(env.app).post("/api/auth/login").send({ role: "mod", password: "modpw" });
    expect(ok.status).toBe(200);
    expect(ok.body.token).toBeTypeOf("string");
  });

  it("never leaks the join code or vote counts to audience endpoints", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    const pub = await request(env.app).get("/api/rounds/active");
    expect(JSON.stringify(pub.body)).not.toContain(round.joinCode);
    const me = await request(env.app).get("/api/voter/me").set(bearer(token));
    expect(JSON.stringify(me.body)).not.toContain(round.joinCode);
    expect(JSON.stringify(me.body)).not.toMatch(/count|tally/i);
  });
});

describe("abuse controls", () => {
  it("rate limits /api/vote per voter (429 with Retry-After)", async () => {
    const env = makeEnv({ RATE_LIMIT_ENABLED: "true", VOTE_PER_MIN_VOTER: "3" });
    const { round } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    await env.rounds.open(round.id);

    const codes: number[] = [];
    let last: request.Response | undefined;
    for (let i = 0; i < 5; i++) {
      last = await vote(env, token, "00000000-0000-4000-8000-000000000000");
      codes.push(last.status);
    }
    expect(codes.slice(0, 3).every((c) => c !== 429)).toBe(true);
    expect(codes.slice(3)).toEqual([429, 429]);
    expect(last!.headers["retry-after"]).toBeDefined();
    expect(last!.body.error.code).toBe("RATE_LIMITED");
  });

  it("per-voter limit does not punish other voters on the same IP", async () => {
    const env = makeEnv({ RATE_LIMIT_ENABLED: "true", VOTE_PER_MIN_VOTER: "2" });
    const { round, candidates } = await lobbyRound(env);
    const a = await registerVoter(env, round.joinCode, 1);
    const b = await registerVoter(env, round.joinCode, 2);
    await env.rounds.open(round.id);
    for (let i = 0; i < 3; i++) await vote(env, a.token, "00000000-0000-4000-8000-000000000000");
    expect((await vote(env, a.token, candidates[0]!.id)).status).toBe(429);
    expect((await vote(env, b.token, candidates[0]!.id)).status).toBe(200);
  });

  it("locks out repeated wrong admin passwords", async () => {
    const env = makeEnv({ RATE_LIMIT_ENABLED: "true", LOGIN_PER_15MIN_IP: "3" });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push((await request(env.app).post("/api/auth/login").send({ role: "admin", password: "bad" + i })).status);
    }
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    // even the right password is refused while locked out
    expect((await request(env.app).post("/api/auth/login").send({ role: "admin", password: "adminpw" })).status).toBe(429);
  });

  it("limits register attempts per IP", async () => {
    const env = makeEnv({ RATE_LIMIT_ENABLED: "true", REGISTER_PER_10MIN_IP: "3" });
    const { round } = await lobbyRound(env);
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) {
      codes.push(
        (await request(env.app).post("/api/voter/register").send({ joinCode: round.joinCode, fullName: `Orang ${i}`, studentId: `ID${i}00`, faculty: "Fakulti Ujian" })).status,
      );
    }
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });

  it("rejects oversized bodies and malformed JSON without crashing", async () => {
    const env = makeEnv();
    const big = await request(env.app).post("/api/auth/login").send({ role: "mod", password: "x".repeat(20_000) });
    expect(big.status).toBe(413);
    const bad = await request(env.app).post("/api/auth/login").set("Content-Type", "application/json").send("{not json");
    expect(bad.status).toBe(400);
    expect((await request(env.app).get("/api/health")).status).toBe(200);
  });

  it("CORS only allows the configured origin", async () => {
    const env = makeEnv();
    const ok = await request(env.app).get("/api/health").set("Origin", "http://localhost:5173");
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    const evil = await request(env.app).get("/api/health").set("Origin", "https://evil.example");
    expect(evil.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("does not leak stack traces", async () => {
    const env = makeEnv();
    const res = await request(env.app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.ts|node_modules/);
  });

  it("voters cannot be created for a round that is only a draft", async () => {
    const env = makeEnv();
    const { round } = await seedRound(env);
    const res = await request(env.app)
      .post("/api/voter/register")
      .send({ joinCode: round.joinCode, fullName: "Ali Abu", studentId: "ID999", faculty: "Fakulti Ujian" });
    expect(res.status).toBe(403);
  });
});

describe("shared-IP safety (venue WiFi / carrier NAT)", () => {
  it("does not throttle authenticated phones sharing one IP, but still throttles anonymous traffic", async () => {
    const env = makeEnv({ RATE_LIMIT_ENABLED: "true", GLOBAL_PER_MIN_IP: "5", VOTE_PER_MIN_IP: "5000" });
    const { round, candidates } = await lobbyRound(env);
    const voters = await Promise.all([1, 2, 3, 4].map((i) => registerVoter(env, round.joinCode, i)));
    await env.rounds.open(round.id);

    // 40 authenticated requests from the same IP: all pass although GLOBAL_PER_MIN_IP is 5
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) for (const v of voters) statuses.push((await request(env.app).get("/api/voter/me").set(bearer(v.token))).status);
    expect(statuses.every((s) => s === 200)).toBe(true);
    for (const v of voters) expect((await vote(env, v.token, candidates[0]!.id)).status).toBe(200);

    // anonymous traffic and junk tokens still hit the ceiling
    const anon: number[] = [];
    for (let i = 0; i < 9; i++) anon.push((await request(env.app).get("/api/rounds/active")).status);
    expect(anon.filter((s) => s === 429).length).toBeGreaterThan(0);
    const junk: number[] = [];
    for (let i = 0; i < 9; i++) junk.push((await request(env.app).get("/api/voter/me").set(bearer("junk"))).status);
    expect(junk).toContain(429);
  });

  it("MAX_VOTERS caps registrations but lets existing voters recover their session", async () => {
    const env = makeEnv({ MAX_VOTERS: "3" });
    const { round } = await lobbyRound(env);
    for (let i = 1; i <= 3; i++) await registerVoter(env, round.joinCode, i);
    const full = await request(env.app)
      .post("/api/voter/register")
      .send({ joinCode: round.joinCode, fullName: "Peserta 99", studentId: "ID1099", faculty: "Fakulti Ujian" });
    expect(full.status).toBe(403);
    expect(full.body.error.message).toMatch(/penuh/i);
    // an existing voter re-registering (e.g. cleared browser data) still works
    const again = await request(env.app)
      .post("/api/voter/register")
      .send({ joinCode: round.joinCode, fullName: "Peserta 1", studentId: "ID1001", faculty: "Fakulti Ujian" });
    expect(again.status).toBe(200);
  });
});
