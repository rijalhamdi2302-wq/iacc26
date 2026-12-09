import "dotenv/config";
import { createServer } from "node:http";
import { loadConfig } from "./config.js";
import { createApp } from "./http/app.js";
import { attachSocket } from "./realtime/socket.js";
import { createRepo } from "./repo/index.js";
import { RoundService } from "./services/roundService.js";
import { VoterService } from "./services/voterService.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const repo = createRepo(config);
  await repo.verifySchema?.();
  const rounds = new RoundService(repo, config);

  // Rebuild state from the database so a restart mid-event loses nothing.
  await rounds.hydrate();
  rounds.start();
  const active = rounds.getActive();
  console.log(
    active
      ? `[boot] resumed round "${active.title}" (${active.status}), ${rounds.totalVotes()} votes`
      : "[boot] no active round",
  );

  const voters = new VoterService(repo, rounds, config.maxVoters);
  const app = createApp({ config, repo, rounds, voters });
  const server = createServer(app);
  const io = attachSocket(server, { config, rounds });

  server.listen(config.port, "0.0.0.0", () => {
    console.log(`[boot] listening on :${config.port} (${config.dataBackend} backend, ${config.nodeEnv})`);
  });

  const shutdown = (signal: string) => {
    console.log(`[shutdown] ${signal}`);
    rounds.stop();
    io.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[fatal]", err instanceof Error ? err.message : err);
  process.exit(1);
});
