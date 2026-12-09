import type { Express } from "express";
import request from "supertest";
import { loadConfig, type Config } from "../src/config.js";
import type { Candidate, Round } from "../src/domain/types.js";
import { createApp } from "../src/http/app.js";
import { MemoryRepo } from "../src/repo/memoryRepo.js";
import { RoundService } from "../src/services/roundService.js";
import { VoterService } from "../src/services/voterService.js";

export interface Env {
  config: Config;
  repo: MemoryRepo;
  rounds: RoundService;
  voters: VoterService;
  app: Express;
}

export function baseEnv(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    NODE_ENV: "test",
    CLIENT_ORIGIN: "http://localhost:5173",
    JWT_SECRET: "test-secret-test-secret-test-secret",
    ADMIN_PASSWORD: "adminpw",
    MOD_PASSWORD: "modpw",
    DATA_BACKEND: "memory",
    RATE_LIMIT_ENABLED: "false",
    ...overrides,
  };
}

export function makeEnv(overrides: Record<string, string> = {}, latencyMs = 0, repo?: MemoryRepo): Env {
  const config = loadConfig(baseEnv(overrides));
  const r = repo ?? new MemoryRepo(latencyMs);
  const rounds = new RoundService(r, config);
  const voters = new VoterService(r, rounds, config.maxVoters);
  const app = createApp({ config, repo: r, rounds, voters });
  return { config, repo: r, rounds, voters, app };
}

export async function login(app: Express, role: "mod" | "admin"): Promise<string> {
  const res = await request(app)
    .post("/api/auth/login")
    .send({ role, password: role === "admin" ? "adminpw" : "modpw" });
  if (res.status !== 200) throw new Error(`login failed ${res.status}`);
  return res.body.token as string;
}

export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

/** Create a draft round with n candidates straight through the repository. */
export async function seedRound(
  env: Env,
  opts: { n?: number; category?: "azan" | "nasheed"; duration?: number; title?: string } = {},
): Promise<{ round: Round; candidates: Candidate[] }> {
  const round = await env.repo.createRound({
    title: opts.title ?? "Test Round",
    category: opts.category ?? "azan",
    durationSeconds: opts.duration ?? 60,
    joinCode: "ABC234",
  });
  const candidates: Candidate[] = [];
  for (let i = 0; i < (opts.n ?? 4); i++) {
    candidates.push(
      await env.repo.createCandidate({ roundId: round.id, name: `Calon ${i + 1}`, subtitle: null, sortOrder: i }),
    );
  }
  return { round, candidates };
}

/** Seed a round and move it into the lobby. */
export async function lobbyRound(env: Env, opts: Parameters<typeof seedRound>[1] = {}) {
  const seeded = await seedRound(env, opts);
  const round = await env.rounds.toLobby(seeded.round.id);
  return { ...seeded, round };
}

export async function registerVoter(
  env: Env,
  joinCode: string,
  i: number,
): Promise<{ token: string; voterId: string }> {
  const res = await request(env.app)
    .post("/api/voter/register")
    .send({ joinCode, fullName: `Peserta ${i}`, studentId: `ID${1000 + i}`, faculty: "Fakulti Ujian" });
  if (res.status !== 200) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  const payload = JSON.parse(Buffer.from(String(res.body.token).split(".")[1]!, "base64url").toString());
  return { token: res.body.token as string, voterId: payload.voterId as string };
}

export const vote = (env: Env, token: string, candidateId: string) =>
  request(env.app).post("/api/vote").set(bearer(token)).send({ candidateId });
