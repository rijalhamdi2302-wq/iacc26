import { AppError, E, UniqueViolation } from "../domain/errors.js";
import type { Round, Voter } from "../domain/types.js";
import type { Repo } from "../repo/Repo.js";
import { normalizeJoinCode, normalizeName, normalizeStudentId, sameName } from "../util/misc.js";
import type { RoundService } from "./roundService.js";

export interface RegisterInput {
  joinCode: string;
  fullName: string;
  studentId: string;
  extra?: Record<string, string>;
}

export class VoterService {
  constructor(
    private readonly repo: Repo,
    private readonly rounds: RoundService,
    private readonly maxVoters = Number.POSITIVE_INFINITY,
  ) {}

  /**
   * Idempotent registration. Same (round, id) + same name returns the existing voter,
   * so someone who cleared their browser can recover their session. Same id with a
   * different name is rejected so a stranger cannot take over somebody's id.
   */
  async register(
    input: RegisterInput,
    ipHash: string | null,
    userAgent: string | null,
  ): Promise<{ voter: Voter; round: Round }> {
    const round = this.rounds.getActive();
    if (!round || (round.status !== "lobby" && round.status !== "open")) throw E.registrationClosed();
    if (normalizeJoinCode(input.joinCode) !== round.joinCode) throw E.invalidJoinCode();

    const studentId = normalizeStudentId(input.studentId);
    const fullName = normalizeName(input.fullName);

    const existing = this.rounds.findVoterByStudent(studentId);
    if (existing) return { voter: this.assertSame(existing, fullName), round };

    if (this.rounds.getTally().joined >= this.maxVoters) {
      throw new AppError("REGISTRATION_CLOSED", 403, "Pendaftaran penuh. Sila hubungi penganjur.");
    }

    try {
      const voter = await this.repo.createVoter({
        roundId: round.id,
        fullName,
        studentId,
        extra: input.extra ?? {},
        ipHash,
        userAgent: userAgent ? userAgent.slice(0, 200) : null,
      });
      this.rounds.trackVoter(voter);
      return { voter, round };
    } catch (err) {
      if (err instanceof UniqueViolation) {
        const found = await this.repo.findVoter(round.id, studentId);
        if (found) {
          this.rounds.trackVoter(found);
          return { voter: this.assertSame(found, fullName), round };
        }
      }
      throw err;
    }
  }

  private assertSame(existing: Voter, fullName: string): Voter {
    if (!sameName(existing.fullName, fullName)) throw E.idTaken();
    return existing;
  }
}
