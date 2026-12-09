import request from "supertest";
import { describe, expect, it } from "vitest";
import { MemoryRepo } from "../src/repo/memoryRepo.js";
import { bearer, lobbyRound, login, makeEnv, registerVoter, vote } from "./helpers.js";

describe("voting rules", () => {
  it("lobby: voters can register and preview candidates but cannot vote", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);

    const me = await request(env.app).get("/api/voter/me").set(bearer(token));
    expect(me.status).toBe(200);
    expect(me.body.round.status).toBe("lobby");
    expect(me.body.hasVoted).toBe(false);
    expect(me.body.candidates).toHaveLength(4);

    const res = await vote(env, token, candidates[0]!.id);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ROUND_NOT_OPEN");
  });

  it("open: one vote accepted, second attempt is 409, choice is remembered", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    await env.rounds.open(round.id);

    const ok = await vote(env, token, candidates[1]!.id);
    expect(ok.status).toBe(200);
    expect(ok.body.candidateName).toBe("Calon 2");

    const again = await vote(env, token, candidates[2]!.id);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe("ALREADY_VOTED");

    const me = await request(env.app).get("/api/voter/me").set(bearer(token));
    expect(me.body.hasVoted).toBe(true);
    expect(me.body.votedCandidateName).toBe("Calon 2");
    expect(env.rounds.getTally().counts[candidates[1]!.id]).toBe(1);
    expect(env.rounds.getTally().total).toBe(1);
  });

  it("closed: votes are rejected immediately", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const a = await registerVoter(env, round.joinCode, 1);
    const b = await registerVoter(env, round.joinCode, 2);
    await env.rounds.open(round.id);
    expect((await vote(env, a.token, candidates[0]!.id)).status).toBe(200);

    await env.rounds.close(round.id);
    const late = await vote(env, b.token, candidates[0]!.id);
    expect(late.status).toBe(403);
    expect(late.body.error.code).toBe("ROUND_NOT_OPEN");
    expect(env.rounds.getTally().total).toBe(1);
  });

  it("rejects a candidate that belongs to another round (400) and a malformed id", async () => {
    const env = makeEnv();
    const first = await lobbyRound(env, { title: "A" });
    const { token } = await registerVoter(env, first.round.joinCode, 1);
    await env.rounds.open(first.round.id);

    const other = await env.repo.createRound({ title: "B", category: "nasheed", durationSeconds: 60, joinCode: "ZZZ999" });
    const foreign = await env.repo.createCandidate({ roundId: other.id, name: "Asing", subtitle: null, sortOrder: 0 });

    const res = await vote(env, token, foreign.id);
    expect(res.status).toBe(400);
    expect((await vote(env, token, "not-a-uuid")).status).toBe(400);
  });

  it("20 concurrent votes from the same voter produce exactly one accepted vote", async () => {
    const env = makeEnv({}, 5);
    const { round, candidates } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    await env.rounds.open(round.id);

    const results = await Promise.all(Array.from({ length: 20 }, () => vote(env, token, candidates[0]!.id)));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(19);
    const votes = await env.repo.listVotes(round.id);
    expect(votes).toHaveLength(1);
    expect(env.rounds.getTally().total).toBe(1);
  });

  it("close racing with in-flight votes: every 200 is counted exactly once, nothing after close", async () => {
    const env = makeEnv({}, 15); // 15 ms simulated DB latency
    const { round, candidates } = await lobbyRound(env, { n: 3 });
    const voters = await Promise.all(Array.from({ length: 60 }, (_, i) => registerVoter(env, round.joinCode, i)));
    await env.rounds.open(round.id);

    const started = voters.map((v, i) => vote(env, v.token, candidates[i % 3]!.id));
    await new Promise((r) => setTimeout(r, 10));
    const closing = env.rounds.close(round.id);
    const closeResolvedAt = Date.now();
    const settled = await Promise.all(started);
    await closing;

    // anything submitted after the close call must be rejected
    const afterClose = await vote(env, voters[0]!.token, candidates[0]!.id);
    expect([403, 409]).toContain(afterClose.status);

    const accepted = settled.filter((r) => r.status === 200).length;
    const rejected = settled.filter((r) => r.status === 403).length;
    expect(accepted + rejected).toBe(60);

    const dbVotes = await env.repo.listVotes(round.id);
    expect(dbVotes).toHaveLength(accepted); // each accepted vote stored exactly once
    expect(new Set(dbVotes.map((v) => v.voterId)).size).toBe(dbVotes.length);
    expect(env.rounds.getTally().total).toBe(accepted);
    const sum = Object.values(env.rounds.getTally().counts).reduce((a, b) => a + b, 0);
    expect(sum).toBe(accepted);
    expect(Date.now() - closeResolvedAt).toBeLessThan(2000);
  });

  it("auto-closes when closesAt is reached", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    await env.rounds.open(round.id, 1);
    expect(env.rounds.getActive()?.status).toBe("open");

    await new Promise((r) => setTimeout(r, 1300));
    expect(env.rounds.getActive()?.status).toBe("closed");
    expect((await vote(env, token, candidates[0]!.id)).status).toBe(403);
    expect((await env.repo.getRound(round.id))?.status).toBe("closed");
  });

  it("extend pushes closesAt forward and keeps voting open", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    await env.rounds.open(round.id, 1);
    await env.rounds.extend(round.id, 30);
    await new Promise((r) => setTimeout(r, 1300));
    expect(env.rounds.getActive()?.status).toBe("open");
    expect((await vote(env, token, candidates[0]!.id)).status).toBe(200);
  });
});

describe("registration", () => {
  it("is idempotent for the same id + name, rejects the same id with another name", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    const send = (body: object) => request(env.app).post("/api/voter/register").send(body);

    const a = await send({ joinCode: round.joinCode, fullName: "Ali Bin Abu", studentId: "cs2024-01", faculty: "Fakulti Ujian" });
    expect(a.status).toBe(200);
    const b = await send({ joinCode: round.joinCode, fullName: "  ali  bin abu ", studentId: "CS2024-01", faculty: "Fakulti Ujian" });
    expect(b.status).toBe(200);
    const idOf = (t: string) => JSON.parse(Buffer.from(t.split(".")[1]!, "base64url").toString()).voterId;
    expect(idOf(b.body.token)).toBe(idOf(a.body.token));

    const c = await send({ joinCode: round.joinCode, fullName: "Orang Lain", studentId: "CS2024-01", faculty: "Fakulti Ujian" });
    expect(c.status).toBe(409);
    expect(c.body.error.code).toBe("ID_TAKEN");
    expect(env.rounds.getTally().joined).toBe(1);
  });

  it("rejects bad join code, invalid input, and registration when no round is live", async () => {
    const env = makeEnv();
    const send = (body: object) => request(env.app).post("/api/voter/register").send(body);

    // valid input but nothing is live yet -> registration closed
    const none = await send({ joinCode: "ABC234", fullName: "Ali", studentId: "ID1", faculty: "Fakulti Ujian" });
    expect(none.status).toBe(403);
    expect(none.body.error.code).toBe("REGISTRATION_CLOSED");
    // invalid input is rejected before anything else
    expect((await send({ joinCode: "ABC234", fullName: "A", studentId: "ID1", faculty: "Fakulti Ujian" })).body.error.code).toBe("VALIDATION");

    const { round } = await lobbyRound(env);
    const wrong = await send({ joinCode: "WRONG1", fullName: "Ali Abu", studentId: "ID123", faculty: "Fakulti Ujian" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe("INVALID_JOIN_CODE");
    expect((await send({ joinCode: round.joinCode, fullName: "<script>", studentId: "ID123", faculty: "Fakulti Ujian" })).status).toBe(400);
    expect((await send({ joinCode: round.joinCode, fullName: "Ali Abu", studentId: "ID 1;DROP", faculty: "Fakulti Ujian" })).status).toBe(400);
    expect((await send({})).status).toBe(400);

    await env.rounds.open(round.id);
    await env.rounds.close(round.id);
    const closed = await send({ joinCode: round.joinCode, fullName: "Ali Abu", studentId: "ID123", faculty: "Fakulti Ujian" });
    expect(closed.status).toBe(403);
    expect(closed.body.error.code).toBe("REGISTRATION_CLOSED");
  });

  it("requires a faculty and exports it in the voters CSV", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    const send = (body: object) => request(env.app).post("/api/voter/register").send(body);
    const missing = await send({ joinCode: round.joinCode, fullName: "Ali Abu", studentId: "FAC001" });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe("VALIDATION");
    const tooShort = await send({ joinCode: round.joinCode, fullName: "Ali Abu", studentId: "FAC001", faculty: "F" });
    expect(tooShort.status).toBe(400);
    const ok = await send({ joinCode: round.joinCode, fullName: "Ali Abu", studentId: "FAC001", faculty: "Fakulti Kejuruteraan Mekanikal" });
    expect(ok.status).toBe(200);

    const admin = await login(env.app, "admin");
    const csv = await request(env.app).get(`/api/admin/rounds/${round.id}/export?type=voters`).set(bearer(admin));
    expect(csv.status).toBe(200);
    expect(csv.text).toContain("Fakulti");
    expect(csv.text).toContain("Fakulti Kejuruteraan Mekanikal");
  });

  it("rotating the join code keeps existing voters working but blocks the old code", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const { token } = await registerVoter(env, round.joinCode, 1);
    const rotated = await env.rounds.rotateCode(round.id);
    expect(rotated.joinCode).not.toBe(round.joinCode);

    const old = await request(env.app)
      .post("/api/voter/register")
      .send({ joinCode: round.joinCode, fullName: "Baru Datang", studentId: "NEW001", faculty: "Fakulti Ujian" });
    expect(old.status).toBe(400);

    await env.rounds.open(round.id);
    expect((await vote(env, token, candidates[0]!.id)).status).toBe(200);
  });
});

describe("restart / hydration", () => {
  it("a fresh process resumes an open round with its counts and still auto-closes", async () => {
    const repo = new MemoryRepo();
    const first = makeEnv({}, 0, repo);
    const { round, candidates } = await lobbyRound(first);
    const a = await registerVoter(first, round.joinCode, 1);
    const b = await registerVoter(first, round.joinCode, 2);
    await first.rounds.open(round.id, 2);
    expect((await vote(first, a.token, candidates[0]!.id)).status).toBe(200);
    first.rounds.stop();

    // "restart": brand-new services over the same database
    const second = makeEnv({}, 0, repo);
    await second.rounds.hydrate();
    expect(second.rounds.getActive()?.status).toBe("open");
    expect(second.rounds.getTally().total).toBe(1);
    expect(second.rounds.getTally().counts[candidates[0]!.id]).toBe(1);

    // old voter token still valid, and still blocked from double voting
    expect((await vote(second, a.token, candidates[1]!.id)).status).toBe(409);
    expect((await vote(second, b.token, candidates[1]!.id)).status).toBe(200);

    await new Promise((r) => setTimeout(r, 2300));
    expect(second.rounds.getActive()?.status).toBe("closed");
  });

  it("closes an overdue round on boot", async () => {
    const repo = new MemoryRepo();
    const first = makeEnv({}, 0, repo);
    const { round } = await lobbyRound(first);
    await first.rounds.open(round.id, 1);
    first.rounds.stop();
    await new Promise((r) => setTimeout(r, 1200));

    const second = makeEnv({}, 0, repo);
    await second.rounds.hydrate();
    expect(second.rounds.getActive()?.status).toBe("closed");
  });
});

describe("reveal", () => {
  it("ranks by votes and reports ties at the top", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env, { n: 3 });
    const vs = await Promise.all([1, 2, 3, 4].map((i) => registerVoter(env, round.joinCode, i)));
    await env.rounds.open(round.id);
    await vote(env, vs[0]!.token, candidates[0]!.id);
    await vote(env, vs[1]!.token, candidates[0]!.id);
    await vote(env, vs[2]!.token, candidates[1]!.id);
    await vote(env, vs[3]!.token, candidates[1]!.id);
    await env.rounds.close(round.id);

    const mod = await login(env.app, "mod");
    const res = await request(env.app).post(`/api/mod/rounds/${round.id}/reveal`).set(bearer(mod));
    expect(res.status).toBe(200);
    expect(res.body.reveal.tieAtTop).toBe(true);
    expect(res.body.reveal.ranking.map((r: { rank: number }) => r.rank)).toEqual([1, 1, 3]);
    expect(res.body.reveal.ranking[2].count).toBe(0);
    expect(res.body.reveal.totalVotes).toBe(4);
    expect(res.body.round.status).toBe("revealed");

    const snapshot = await request(env.app).get("/api/mod/round").set(bearer(mod));
    expect(snapshot.body.reveal.ranking).toHaveLength(3);
  });

  it("cannot reveal an open round or open an already closed round", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    await env.rounds.open(round.id);
    await expect(env.rounds.reveal(round.id)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
    await env.rounds.close(round.id);
    await expect(env.rounds.open(round.id)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });
});
