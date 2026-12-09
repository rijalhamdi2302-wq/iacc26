import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import type { Server } from "socket.io";
import { afterEach, describe, expect, it } from "vitest";
import { attachSocket } from "../src/realtime/socket.js";
import { lobbyRound, login, makeEnv, registerVoter, vote, type Env } from "./helpers.js";

let server: HttpServer | null = null;
let io: Server | null = null;
const sockets: Socket[] = [];

afterEach(async () => {
  sockets.splice(0).forEach((s) => s.close());
  io?.close();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
  io = null;
});

async function boot(env: Env): Promise<string> {
  server = createServer(env.app);
  io = attachSocket(server, { config: env.config, rounds: env.rounds });
  env.rounds.start();
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
}

function client(url: string, token: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const s = connect(url, { auth: { token }, transports: ["websocket"], reconnection: false });
    sockets.push(s);
    s.on("connect", () => resolve(s));
    s.on("connect_error", (e) => reject(e));
  });
}

const collect = (s: Socket, event: string) => {
  const got: unknown[] = [];
  s.on(event, (p) => got.push(p));
  return got;
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("socket.io realtime", () => {
  it("rejects connections without a valid token", async () => {
    const env = makeEnv();
    const url = await boot(env);
    await expect(client(url, "garbage")).rejects.toThrow(/unauthorized/);
    await expect(client(url, "")).rejects.toThrow(/unauthorized/);
  });

  it("audience gets state changes but never tallies; mod gets throttled tallies", async () => {
    const env = makeEnv();
    const { round, candidates } = await lobbyRound(env);
    const url = await boot(env);

    const voters = await Promise.all([1, 2, 3, 4, 5].map((i) => registerVoter(env, round.joinCode, i)));
    const audience = await client(url, voters[0]!.token);
    const mod = await client(url, await login(env.app, "mod"));

    const audState = collect(audience, "round:state");
    const audTally = collect(audience, "tally");
    const audReveal = collect(audience, "reveal");
    const modTally = collect(mod, "tally");
    const modReveal = collect(mod, "reveal");
    await wait(100);

    await env.rounds.open(round.id);
    for (const v of voters) await vote(env, v.token, candidates[0]!.id);
    await wait(900);

    expect((audState.at(-1) as { status: string }).status).toBe("open");
    expect(audTally).toHaveLength(0);
    expect(modTally.length).toBeGreaterThan(0);
    // 5 votes landed within a few ms: they must be batched, not 5 emits
    expect(modTally.length).toBeLessThanOrEqual(3);
    expect((modTally.at(-1) as { total: number }).total).toBe(5);

    await env.rounds.close(round.id);
    await wait(100);
    expect((audState.at(-1) as { status: string }).status).toBe("closed");

    await env.rounds.reveal(round.id);
    await wait(100);
    expect(modReveal).toHaveLength(1);
    expect(audReveal).toHaveLength(0);
  });

  it("close reaches audience sockets immediately", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    const url = await boot(env);
    const v = await registerVoter(env, round.joinCode, 1);
    const audience = await client(url, v.token);
    await env.rounds.open(round.id);
    await wait(50);
    const closedAt = new Promise<number>((resolve) =>
      audience.on("round:state", (p: { status: string }) => p.status === "closed" && resolve(Date.now())),
    );
    const t0 = Date.now();
    await env.rounds.close(round.id);
    expect((await closedAt) - t0).toBeLessThan(500);
  });

  it("a new connection for the same voter replaces the old one", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    const url = await boot(env);
    const v = await registerVoter(env, round.joinCode, 1);
    const first = await client(url, v.token);
    const dropped = new Promise<string>((resolve) => first.on("disconnect", (reason) => resolve(reason)));
    await client(url, v.token);
    expect(await dropped).toBe("io server disconnect");
  });

  it("late joiners get the current state on connect", async () => {
    const env = makeEnv();
    const { round } = await lobbyRound(env);
    await env.rounds.open(round.id);
    const url = await boot(env);
    const v = await registerVoter(env, round.joinCode, 1);
    const s = new Promise<{ status: string }>((resolve) => {
      const sock = connect(url, { auth: { token: v.token }, transports: ["websocket"], reconnection: false });
      sockets.push(sock);
      sock.on("round:state", resolve);
    });
    expect((await s).status).toBe("open");
  });
});
