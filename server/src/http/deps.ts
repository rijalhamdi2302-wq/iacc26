import type { Config } from "../config.js";
import type { Repo } from "../repo/Repo.js";
import type { RoundService } from "../services/roundService.js";
import type { VoterService } from "../services/voterService.js";

export interface Deps {
  config: Config;
  repo: Repo;
  rounds: RoundService;
  voters: VoterService;
}
