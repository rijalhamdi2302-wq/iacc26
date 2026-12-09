import type { Config } from "../config.js";
import { MemoryRepo } from "./memoryRepo.js";
import type { Repo } from "./Repo.js";
import { SupabaseRepo } from "./supabaseRepo.js";

export function createRepo(config: Config): Repo {
  if (config.dataBackend === "memory") return new MemoryRepo(config.memoryLatencyMs);
  return new SupabaseRepo(config.supabaseUrl, config.supabaseServiceKey, config.supabaseBucket);
}

export type { Repo } from "./Repo.js";
export { MemoryRepo } from "./memoryRepo.js";
