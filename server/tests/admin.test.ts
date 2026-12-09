import request from "supertest";
import { describe, expect, it } from "vitest";
import { bearer, login, makeEnv, registerVoter, vote } from "./helpers.js";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

describe("admin workflow", () => {
  it("creates a round + candidates, runs it through the mod API, exports results", async () => {
    const env = makeEnv();
    const admin = await login(env.app, "admin");
    const mod = await login(env.app, "mod");

    const created = await request(env.app)
      .post("/api/admin/rounds")
      .set(bearer(admin))
      .send({ title: "Azan Malam 1", category: "azan", durationSeconds: 120 });
    expect(created.status).toBe(201);
    const round = created.body.round;
    expect(round.status).toBe("draft");

    // lobby needs at least 2 candidates
    const early = await request(env.app).post(`/api/mod/rounds/${round.id}/lobby`).set(bearer(mod));
    expect(early.status).toBe(409);

    const names = ["Aiman", "Bilal", "Danial"];
    const cands = [];
    for (const name of names) {
      const r = await request(env.app)
        .post(`/api/admin/rounds/${round.id}/candidates`)
        .set(bearer(admin))
        .send({ name, subtitle: "Kolej A" });
      expect(r.status).toBe(201);
      cands.push(r.body.candidate);
    }

    const reorder = await request(env.app)
      .put(`/api/admin/rounds/${round.id}/candidates/order`)
      .set(bearer(admin))
      .send({ ids: [cands[2].id, cands[0].id, cands[1].id] });
    expect(reorder.body.candidates.map((c: { name: string }) => c.name)).toEqual(["Danial", "Aiman", "Bilal"]);

    const lobby = await request(env.app).post(`/api/mod/rounds/${round.id}/lobby`).set(bearer(mod));
    expect(lobby.status).toBe(200);
    expect(lobby.body.joinCode).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    const joinCode = lobby.body.joinCode as string;

    const v1 = await registerVoter(env, joinCode, 1);
    const v2 = await registerVoter(env, joinCode, 2);

    // candidates are still editable in the lobby, locked once voting opens
    const rename = await request(env.app).patch(`/api/admin/candidates/${cands[0].id}`).set(bearer(admin)).send({ name: "Aiman Hakim" });
    expect(rename.status).toBe(200);

    expect((await request(env.app).post(`/api/mod/rounds/${round.id}/open`).set(bearer(mod)).send({})).status).toBe(200);
    const locked = await request(env.app).patch(`/api/admin/candidates/${cands[0].id}`).set(bearer(admin)).send({ name: "Curang" });
    expect(locked.status).toBe(409);

    expect((await vote(env, v1.token, cands[0].id)).status).toBe(200);
    expect((await vote(env, v2.token, cands[0].id)).status).toBe(200);
    expect((await request(env.app).post(`/api/mod/rounds/${round.id}/close`).set(bearer(mod))).status).toBe(200);

    const csv = await request(env.app).get(`/api/admin/rounds/${round.id}/export?type=results`).set(bearer(admin));
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("Aiman Hakim,2");
    expect(csv.text).toContain("JUMLAH,2");

    const voters = await request(env.app).get(`/api/admin/rounds/${round.id}/export?type=voters`).set(bearer(admin));
    expect(voters.text).toContain("Peserta 1");
    expect(voters.text).not.toContain("Aiman"); // no voter -> choice link here

    expect((await request(env.app).get(`/api/admin/rounds/${round.id}/export?type=audit`).set(bearer(admin))).status).toBe(400);
    const audit = await request(env.app).get(`/api/admin/rounds/${round.id}/export?type=audit&confirm=audit`).set(bearer(admin));
    expect(audit.text).toContain("Aiman Hakim");
  });

  it("reset needs a typed confirmation, wipes data and returns to the lobby", async () => {
    const env = makeEnv();
    const admin = await login(env.app, "admin");
    const round = (await request(env.app).post("/api/admin/rounds").set(bearer(admin)).send({ title: "Latihan", category: "nasheed" })).body.round;
    for (const name of ["A", "B"]) await request(env.app).post(`/api/admin/rounds/${round.id}/candidates`).set(bearer(admin)).send({ name });
    const mod = await login(env.app, "mod");
    const code = (await request(env.app).post(`/api/mod/rounds/${round.id}/lobby`).set(bearer(mod))).body.joinCode;
    const v = await registerVoter(env, code, 1);
    await env.rounds.open(round.id);
    const cands = await env.repo.listCandidates(round.id);
    await vote(env, v.token, cands[0]!.id);
    await env.rounds.close(round.id);

    expect((await request(env.app).post(`/api/admin/rounds/${round.id}/reset`).set(bearer(admin)).send({})).status).toBe(400);
    expect((await request(env.app).post(`/api/admin/rounds/${round.id}/reset`).set(bearer(admin)).send({ confirm: "nope" })).status).toBe(400);
    const ok = await request(env.app).post(`/api/admin/rounds/${round.id}/reset`).set(bearer(admin)).send({ confirm: "RESET" });
    expect(ok.status).toBe(200);
    expect(ok.body.round.status).toBe("lobby");
    expect(env.rounds.getTally()).toMatchObject({ total: 0, joined: 0 });
    expect(await env.repo.listVotes(round.id)).toHaveLength(0);
    expect(await env.repo.listVoters(round.id)).toHaveLength(0);
    expect(ok.body.joinCode).not.toBe(code);
  });

  it("only one round may be live at a time", async () => {
    const env = makeEnv();
    const admin = await login(env.app, "admin");
    const mod = await login(env.app, "mod");
    const make = async (title: string) => {
      const r = (await request(env.app).post("/api/admin/rounds").set(bearer(admin)).send({ title, category: "azan" })).body.round;
      for (const name of ["A", "B"]) await request(env.app).post(`/api/admin/rounds/${r.id}/candidates`).set(bearer(admin)).send({ name });
      return r;
    };
    const one = await make("Satu");
    const two = await make("Dua");
    expect((await request(env.app).post(`/api/mod/rounds/${one.id}/lobby`).set(bearer(mod))).status).toBe(200);
    const blocked = await request(env.app).post(`/api/mod/rounds/${two.id}/lobby`).set(bearer(mod));
    expect(blocked.status).toBe(409);

    // after reveal the next round may start
    await env.rounds.open(one.id);
    await env.rounds.close(one.id);
    await env.rounds.reveal(one.id);
    expect((await request(env.app).post(`/api/mod/rounds/${two.id}/lobby`).set(bearer(mod))).status).toBe(200);
    expect(env.rounds.getActive()?.id).toBe(two.id);
  });

  it("photo upload accepts real images only (magic bytes), enforces 1 MB", async () => {
    const env = makeEnv();
    const admin = await login(env.app, "admin");
    const round = (await request(env.app).post("/api/admin/rounds").set(bearer(admin)).send({ title: "Foto", category: "azan" })).body.round;
    const cand = (await request(env.app).post(`/api/admin/rounds/${round.id}/candidates`).set(bearer(admin)).send({ name: "A" })).body.candidate;

    const good = await request(env.app).post(`/api/admin/candidates/${cand.id}/photo`).set(bearer(admin)).attach("file", PNG, "x.png");
    expect(good.status).toBe(200);
    expect(good.body.candidate.photoUrl).toMatch(/^data:image\/png/);

    const fake = await request(env.app)
      .post(`/api/admin/candidates/${cand.id}/photo`)
      .set(bearer(admin))
      .attach("file", Buffer.from("MZ this is an exe"), { filename: "evil.png", contentType: "image/png" });
    expect(fake.status).toBe(400);

    const huge = await request(env.app)
      .post(`/api/admin/candidates/${cand.id}/photo`)
      .set(bearer(admin))
      .attach("file", Buffer.concat([PNG, Buffer.alloc(1_200_000)]), "big.png");
    expect(huge.status).toBe(400);
  });

  it("validates admin input", async () => {
    const env = makeEnv();
    const admin = await login(env.app, "admin");
    expect((await request(env.app).post("/api/admin/rounds").set(bearer(admin)).send({ title: "x", category: "azan" })).status).toBe(400);
    expect((await request(env.app).post("/api/admin/rounds").set(bearer(admin)).send({ title: "Valid", category: "lagu" })).status).toBe(400);
    expect((await request(env.app).post("/api/admin/rounds").set(bearer(admin)).send({ title: "Valid", category: "azan", durationSeconds: 1 })).status).toBe(400);
  });
});
