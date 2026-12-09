/**
 * Creates two draft rounds with placeholder candidates so you have something to click through.
 *   npm run seed
 * Replace names/photos from the admin screen afterwards. Re-running adds more rounds.
 */
import "dotenv/config";
import { loadConfig } from "../src/config.js";
import { createRepo } from "../src/repo/index.js";
import { generateJoinCode } from "../src/util/misc.js";

async function main() {
  const config = loadConfig();
  const repo = createRepo(config);
  await repo.verifySchema?.();

  const sets = [
    {
      title: "Pertandingan Azan (Contoh)",
      category: "azan" as const,
      names: ["Muhammad Aiman", "Ahmad Bilal", "Danial Hakim", "Faris Irfan", "Hafiz Zikri", "Khairul Anwar", "Luqman Hakim", "Syafiq Rahman"],
    },
    {
      title: "Pertandingan Nasheed (Contoh)",
      category: "nasheed" as const,
      names: ["Kumpulan Al-Falah", "Kumpulan An-Nur", "Kumpulan Al-Hidayah", "Kumpulan As-Salam", "Kumpulan Ar-Rahmah", "Kumpulan Al-Amin"],
    },
  ];

  for (const s of sets) {
    const round = await repo.createRound({
      title: s.title,
      category: s.category,
      durationSeconds: 1800,
      joinCode: generateJoinCode(),
    });
    for (const [i, name] of s.names.entries()) {
      await repo.createCandidate({ roundId: round.id, name, subtitle: null, sortOrder: i });
    }
    console.log(`created "${s.title}" with ${s.names.length} candidates`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
