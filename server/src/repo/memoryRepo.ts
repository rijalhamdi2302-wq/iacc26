import { randomUUID } from "node:crypto";
import { UniqueViolation } from "../domain/errors.js";
import type { Candidate, Round, Vote, Voter } from "../domain/types.js";
import type {
  CandidatePatch,
  NewCandidate,
  NewRound,
  NewVote,
  NewVoter,
  Repo,
  RoundPatch,
} from "./Repo.js";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * In-memory repository. Enforces the same uniqueness rules as the SQL schema
 * so tests exercise the real invariants. `latencyMs` simulates a network database.
 */
export class MemoryRepo implements Repo {
  private rounds = new Map<string, Round>();
  private candidates = new Map<string, Candidate>();
  private voters = new Map<string, Voter>();
  private votes = new Map<string, Vote>();
  private voterKey = new Set<string>(); // `${roundId}|${studentId}`
  private voteKey = new Set<string>(); // `${roundId}|${voterId}`

  constructor(private readonly latencyMs = 0) {}

  private async lag(): Promise<void> {
    if (this.latencyMs > 0) await sleep(this.latencyMs);
  }

  async ping(): Promise<void> {
    await this.lag();
  }

  async listRounds(): Promise<Round[]> {
    await this.lag();
    return [...this.rounds.values()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((r) => ({ ...r }));
  }

  async getRound(id: string): Promise<Round | null> {
    await this.lag();
    const r = this.rounds.get(id);
    return r ? { ...r } : null;
  }

  async createRound(input: NewRound): Promise<Round> {
    await this.lag();
    const round: Round = {
      id: randomUUID(),
      title: input.title,
      category: input.category,
      status: "draft",
      joinCode: input.joinCode,
      durationSeconds: input.durationSeconds,
      openedAt: null,
      closesAt: null,
      closedAt: null,
      createdAt: new Date().toISOString(),
    };
    this.rounds.set(round.id, round);
    return { ...round };
  }

  async updateRound(id: string, patch: RoundPatch): Promise<Round> {
    await this.lag();
    const r = this.rounds.get(id);
    if (!r) throw new Error("round not found");
    Object.assign(r, patch);
    return { ...r };
  }

  async deleteRound(id: string): Promise<void> {
    await this.lag();
    this.rounds.delete(id);
    for (const c of [...this.candidates.values()]) if (c.roundId === id) this.candidates.delete(c.id);
    await this.clearRoundData(id);
  }

  async findLiveRound(): Promise<Round | null> {
    await this.lag();
    const live = [...this.rounds.values()].find((r) => ["lobby", "open", "closed"].includes(r.status));
    return live ? { ...live } : null;
  }

  async findLatestRevealed(): Promise<Round | null> {
    await this.lag();
    const list = [...this.rounds.values()]
      .filter((r) => r.status === "revealed")
      .sort((a, b) => (b.closedAt ?? "").localeCompare(a.closedAt ?? ""));
    return list[0] ? { ...list[0] } : null;
  }

  async listCandidates(roundId: string): Promise<Candidate[]> {
    await this.lag();
    return [...this.candidates.values()]
      .filter((c) => c.roundId === roundId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((c) => ({ ...c }));
  }

  async getCandidate(id: string): Promise<Candidate | null> {
    await this.lag();
    const c = this.candidates.get(id);
    return c ? { ...c } : null;
  }

  async createCandidate(input: NewCandidate): Promise<Candidate> {
    await this.lag();
    const c: Candidate = { id: randomUUID(), photoUrl: null, ...input };
    this.candidates.set(c.id, c);
    return { ...c };
  }

  async updateCandidate(id: string, patch: CandidatePatch): Promise<Candidate> {
    await this.lag();
    const c = this.candidates.get(id);
    if (!c) throw new Error("candidate not found");
    Object.assign(c, patch);
    return { ...c };
  }

  async deleteCandidate(id: string): Promise<void> {
    await this.lag();
    this.candidates.delete(id);
  }

  async reorderCandidates(roundId: string, orderedIds: string[]): Promise<void> {
    await this.lag();
    orderedIds.forEach((id, i) => {
      const c = this.candidates.get(id);
      if (c && c.roundId === roundId) c.sortOrder = i;
    });
  }

  async listVoters(roundId: string): Promise<Voter[]> {
    await this.lag();
    return [...this.voters.values()]
      .filter((v) => v.roundId === roundId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((v) => ({ ...v }));
  }

  async findVoter(roundId: string, studentId: string): Promise<Voter | null> {
    await this.lag();
    const v = [...this.voters.values()].find((x) => x.roundId === roundId && x.studentId === studentId);
    return v ? { ...v } : null;
  }

  async createVoter(input: NewVoter): Promise<Voter> {
    await this.lag();
    const key = `${input.roundId}|${input.studentId}`;
    if (this.voterKey.has(key)) throw new UniqueViolation("voters_round_student");
    this.voterKey.add(key);
    const v: Voter = { id: randomUUID(), createdAt: new Date().toISOString(), ...input };
    this.voters.set(v.id, v);
    return { ...v };
  }

  async listVotes(roundId: string): Promise<Vote[]> {
    await this.lag();
    return [...this.votes.values()].filter((v) => v.roundId === roundId).map((v) => ({ ...v }));
  }

  async insertVote(input: NewVote): Promise<Vote> {
    await this.lag();
    const key = `${input.roundId}|${input.voterId}`;
    // The uniqueness check and the insert happen with no await in between,
    // so concurrent requests cannot both succeed (mirrors a DB unique index).
    if (this.voteKey.has(key)) throw new UniqueViolation("votes_round_voter");
    this.voteKey.add(key);
    const v: Vote = { id: randomUUID(), createdAt: new Date().toISOString(), ...input };
    this.votes.set(v.id, v);
    return { ...v };
  }

  async clearRoundData(roundId: string): Promise<void> {
    await this.lag();
    for (const v of [...this.votes.values()]) {
      if (v.roundId === roundId) {
        this.votes.delete(v.id);
        this.voteKey.delete(`${v.roundId}|${v.voterId}`);
      }
    }
    for (const v of [...this.voters.values()]) {
      if (v.roundId === roundId) {
        this.voters.delete(v.id);
        this.voterKey.delete(`${v.roundId}|${v.studentId}`);
      }
    }
  }

  async uploadPhoto(_key: string, data: Buffer, contentType: string): Promise<string> {
    await this.lag();
    return `data:${contentType};base64,${data.toString("base64")}`;
  }
}
