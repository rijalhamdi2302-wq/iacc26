import { EventEmitter } from "node:events";
import type { Config } from "../config.js";
import { E, UniqueViolation } from "../domain/errors.js";
import type {
  Candidate,
  CandidateDTO,
  RankingEntry,
  RevealPayload,
  Round,
  RoundDTO,
  StatePayload,
  TallyPayload,
  Vote,
  Voter,
} from "../domain/types.js";
import type { Repo } from "../repo/Repo.js";
import { generateJoinCode, sleep } from "../util/misc.js";

export const TALLY_INTERVAL_MS = 400;
const RECONCILE_INTERVAL_MS = 30_000;

export interface ServiceEvents {
  state: [StatePayload];
  tally: [TallyPayload];
  reveal: [RevealPayload];
}

/**
 * Owns the single "active" round. Everything a vote needs is in memory so the hot
 * path (cast vote, poll /me, tally broadcast) never waits on the database except
 * for the one INSERT that carries the unique-vote guarantee.
 */
export class RoundService {
  readonly bus = new EventEmitter();

  private active: Round | null = null;
  private candidates: Candidate[] = [];
  private counts = new Map<string, number>();
  private votedBy = new Map<string, string>(); // voterId -> candidateId
  private votersByStudent = new Map<string, Voter>();
  private votersById = new Map<string, Voter>();
  private ranking: RevealPayload | null = null;

  private pending = 0;
  private closing: Promise<Round> | null = null;
  private transitioning = false;
  private dirty = false;

  private closeTimer: NodeJS.Timeout | null = null;
  private tallyTimer: NodeJS.Timeout | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly repo: Repo,
    private readonly config: Pick<Config, "nodeEnv">,
    private readonly now: () => number = Date.now,
  ) {}

  /* ------------------------------------------------------------------ */
  /* lifecycle                                                           */
  /* ------------------------------------------------------------------ */

  /** Rebuild all in-memory state from the database. Safe to call on every boot. */
  async hydrate(): Promise<void> {
    const live = (await this.repo.findLiveRound()) ?? (await this.repo.findLatestRevealed());
    if (!live) {
      this.clearState();
      return;
    }
    await this.loadRound(live);
    if (live.status === "revealed") this.ranking = this.buildReveal();
    if (live.status === "open") {
      const closesAt = live.closesAt ? Date.parse(live.closesAt) : 0;
      if (closesAt <= this.now()) await this.close(live.id);
      else this.armCloseTimer();
    }
  }

  start(): void {
    this.tallyTimer ??= setInterval(() => this.flushTally(), TALLY_INTERVAL_MS);
    this.reconcileTimer ??= setInterval(() => {
      void this.reconcile().catch((e) => console.error("[reconcile]", (e as Error).message));
    }, RECONCILE_INTERVAL_MS);
    this.tallyTimer.unref?.();
    this.reconcileTimer.unref?.();
  }

  stop(): void {
    for (const t of [this.closeTimer, this.tallyTimer, this.reconcileTimer]) if (t) clearInterval(t);
    this.closeTimer = this.tallyTimer = this.reconcileTimer = null;
  }

  private clearState(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    this.active = null;
    this.candidates = [];
    this.counts = new Map();
    this.votedBy = new Map();
    this.votersByStudent = new Map();
    this.votersById = new Map();
    this.ranking = null;
    this.dirty = false;
  }

  private async loadRound(round: Round): Promise<void> {
    const [candidates, voters, votes] = await Promise.all([
      this.repo.listCandidates(round.id),
      this.repo.listVoters(round.id),
      this.repo.listVotes(round.id),
    ]);
    this.clearState();
    this.active = { ...round };
    this.candidates = candidates;
    this.votersByStudent = new Map(voters.map((v) => [v.studentId, v]));
    this.votersById = new Map(voters.map((v) => [v.id, v]));
    this.applyVotes(votes);
  }

  private applyVotes(votes: Vote[]): void {
    this.counts = new Map(this.candidates.map((c) => [c.id, 0]));
    this.votedBy = new Map();
    for (const v of votes) {
      this.votedBy.set(v.voterId, v.candidateId);
      this.counts.set(v.candidateId, (this.counts.get(v.candidateId) ?? 0) + 1);
    }
    this.dirty = true;
  }

  /** Re-count from the database so memory can never drift from the source of truth. */
  async reconcile(): Promise<void> {
    const a = this.active;
    if (!a || (a.status !== "open" && a.status !== "closed")) return;
    if (this.pending > 0 || this.closing) return;
    const votes = await this.repo.listVotes(a.id);
    if (this.active?.id !== a.id || this.pending > 0) return;
    const before = this.totalVotes();
    this.applyVotes(votes);
    if (before !== votes.length) console.warn(`[reconcile] corrected vote count ${before} -> ${votes.length}`);
  }

  /* ------------------------------------------------------------------ */
  /* read access                                                         */
  /* ------------------------------------------------------------------ */

  getActive(): Round | null {
    return this.active ? { ...this.active } : null;
  }

  toDTO(round: Round): RoundDTO {
    return {
      id: round.id,
      title: round.title,
      category: round.category,
      status: round.status,
      durationSeconds: round.durationSeconds,
      closesAt: round.closesAt,
      serverTime: new Date(this.now()).toISOString(),
    };
  }

  statePayload(round: Round): StatePayload {
    return {
      roundId: round.id,
      status: round.status,
      closesAt: round.closesAt,
      serverTime: new Date(this.now()).toISOString(),
    };
  }

  candidateDTOs(list: Candidate[] = this.candidates): CandidateDTO[] {
    return list.map((c) => ({
      id: c.id,
      name: c.name,
      subtitle: c.subtitle,
      photoUrl: c.photoUrl,
      sortOrder: c.sortOrder,
    }));
  }

  getCandidates(): Candidate[] {
    return this.candidates.map((c) => ({ ...c }));
  }

  totalVotes(): number {
    return this.votedBy.size;
  }

  getTally(): TallyPayload {
    const counts: Record<string, number> = {};
    for (const c of this.candidates) counts[c.id] = this.counts.get(c.id) ?? 0;
    return { counts, total: this.votedBy.size, joined: this.votersById.size };
  }

  getReveal(): RevealPayload | null {
    if (this.active?.status !== "revealed") return null;
    this.ranking ??= this.buildReveal();
    return this.ranking;
  }

  hasVoted(voterId: string): { voted: boolean; candidate: Candidate | null } {
    const cid = this.votedBy.get(voterId);
    if (!cid) return { voted: false, candidate: null };
    return { voted: true, candidate: this.candidates.find((c) => c.id === cid) ?? null };
  }

  findVoterByStudent(studentId: string): Voter | null {
    return this.votersByStudent.get(studentId) ?? null;
  }

  trackVoter(voter: Voter): void {
    if (this.active?.id !== voter.roundId) return;
    this.votersByStudent.set(voter.studentId, voter);
    this.votersById.set(voter.id, voter);
    this.dirty = true;
  }

  /** Called after the admin edits candidates of the live round. */
  async refreshCandidates(roundId: string): Promise<void> {
    if (this.active?.id !== roundId) return;
    this.candidates = await this.repo.listCandidates(roundId);
    for (const c of this.candidates) if (!this.counts.has(c.id)) this.counts.set(c.id, 0);
    this.dirty = true;
  }

  /* ------------------------------------------------------------------ */
  /* transitions                                                         */
  /* ------------------------------------------------------------------ */

  private async guarded<T>(fn: () => Promise<T>): Promise<T> {
    if (this.transitioning) throw E.invalidTransition("Sistem sedang memproses tindakan lain. Cuba lagi.");
    this.transitioning = true;
    try {
      return await fn();
    } finally {
      this.transitioning = false;
    }
  }

  private requireActive(id: string): Round {
    if (!this.active || this.active.id !== id) throw E.invalidTransition("Pusingan ini bukan pusingan aktif");
    return this.active;
  }

  /** draft -> lobby: makes this round the active one. */
  async toLobby(id: string): Promise<Round> {
    return this.guarded(async () => {
      const round = await this.repo.getRound(id);
      if (!round) throw E.notFound("Pusingan tidak dijumpai");
      if (round.status !== "draft") throw E.invalidTransition("Hanya pusingan draf boleh dibuka ke lobi");
      const live = await this.repo.findLiveRound();
      if (live && live.id !== id) throw E.invalidTransition("Ada pusingan lain yang masih aktif. Tutup dan paparkan keputusan dahulu.");
      const candidates = await this.repo.listCandidates(id);
      if (candidates.length < 2) throw E.invalidTransition("Tambah sekurang-kurangnya 2 calon dahulu");
      const updated = await this.repo.updateRound(id, { status: "lobby" });
      await this.loadRound(updated);
      this.emitState();
      return { ...updated };
    });
  }

  /** lobby -> open. closesAt is computed on the server clock. */
  async open(id: string, durationSeconds?: number): Promise<Round> {
    return this.guarded(async () => {
      const a = this.requireActive(id);
      if (a.status !== "lobby") throw E.invalidTransition("Undian hanya boleh dibuka dari lobi");
      if (this.candidates.length < 2) throw E.invalidTransition("Perlu sekurang-kurangnya 2 calon");
      const duration = durationSeconds ?? a.durationSeconds;
      const openedAtMs = this.now();
      const updated = await this.repo.updateRound(id, {
        status: "open",
        durationSeconds: duration,
        openedAt: new Date(openedAtMs).toISOString(),
        closesAt: new Date(openedAtMs + duration * 1000).toISOString(),
        closedAt: null,
      });
      this.active = { ...updated };
      this.armCloseTimer();
      this.emitState();
      this.dirty = true;
      return { ...updated };
    });
  }

  async extend(id: string, seconds: number): Promise<Round> {
    return this.guarded(async () => {
      const a = this.requireActive(id);
      if (a.status !== "open" || !a.closesAt) throw E.invalidTransition("Hanya undian yang sedang dibuka boleh dilanjutkan");
      const closesAt = new Date(Math.max(Date.parse(a.closesAt), this.now()) + seconds * 1000).toISOString();
      const updated = await this.repo.updateRound(id, { closesAt });
      if (this.active?.status !== "open") throw E.invalidTransition("Undian sudah ditutup");
      this.active = { ...this.active, closesAt: updated.closesAt };
      this.armCloseTimer();
      this.emitState();
      return { ...this.active };
    });
  }

  /**
   * open -> closed. Order matters:
   *  1. flip in-memory status synchronously, so castVote() rejects from this instant
   *  2. tell everyone (audience forms lock immediately)
   *  3. wait for vote inserts that were already in flight
   *  4. recount from the database and persist
   */
  close(id: string): Promise<Round> {
    const a = this.active;
    if (!a || a.id !== id) return Promise.reject(E.invalidTransition("Pusingan ini bukan pusingan aktif"));
    if (this.closing) return this.closing;
    if (a.status === "closed" || a.status === "revealed") return Promise.resolve({ ...a });
    if (a.status !== "open") return Promise.reject(E.invalidTransition("Hanya undian yang sedang dibuka boleh ditutup"));

    a.status = "closed";
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    a.closedAt = new Date(this.now()).toISOString();
    this.emitState();

    this.closing = this.finishClose(a).finally(() => {
      this.closing = null;
    });
    return this.closing;
  }

  private async finishClose(a: Round): Promise<Round> {
    const persist = this.repo.updateRound(a.id, { status: "closed", closedAt: a.closedAt });
    const recount = (async () => {
      await this.drain();
      const votes = await this.repo.listVotes(a.id);
      this.applyVotes(votes);
    })();
    const [updated] = await Promise.all([persist, recount]);
    if (this.active?.id === a.id) this.active = { ...updated, status: "closed" };
    this.dirty = true;
    this.flushTally();
    return { ...(this.active ?? updated) };
  }

  /** closed -> revealed */
  async reveal(id: string): Promise<{ round: Round; reveal: RevealPayload }> {
    return this.guarded(async () => {
      const a = this.requireActive(id);
      if (a.status !== "closed") throw E.invalidTransition("Tutup undian dahulu sebelum paparkan pemenang");
      const reveal = this.buildReveal();
      const updated = await this.repo.updateRound(id, { status: "revealed" });
      this.active = { ...updated };
      this.ranking = reveal;
      this.emitState();
      this.bus.emit("reveal", reveal);
      return { round: { ...updated }, reveal };
    });
  }

  /** Re-emit the reveal (for the "replay" button). */
  replayReveal(id: string): RevealPayload {
    this.requireActive(id);
    const r = this.getReveal();
    if (!r) throw E.invalidTransition("Pemenang belum dipaparkan");
    this.bus.emit("reveal", r);
    return r;
  }

  async rotateCode(id: string): Promise<Round> {
    const a = this.requireActive(id);
    const updated = await this.repo.updateRound(id, { joinCode: generateJoinCode() });
    this.active = { ...a, joinCode: updated.joinCode };
    return { ...this.active };
  }

  /** Wipe votes + voters and put the round back in the lobby (for rehearsals). */
  async reset(id: string): Promise<Round> {
    return this.guarded(async () => {
      const round = await this.repo.getRound(id);
      if (!round) throw E.notFound("Pusingan tidak dijumpai");
      if (this.closing) await this.closing;
      const live = await this.repo.findLiveRound();
      if (live && live.id !== id) throw E.invalidTransition("Ada pusingan lain yang masih aktif");
      if (round.status === "draft") throw E.invalidTransition("Pusingan masih draf");
      if (this.active?.id === id) {
        if (this.pending > 0) await this.drain();
        if (this.closeTimer) clearTimeout(this.closeTimer);
        this.closeTimer = null;
      }
      await this.repo.clearRoundData(id);
      const updated = await this.repo.updateRound(id, {
        status: "lobby",
        openedAt: null,
        closesAt: null,
        closedAt: null,
        joinCode: generateJoinCode(),
      });
      await this.loadRound(updated);
      this.emitState();
      return { ...updated };
    });
  }

  /** Delete voters + votes after the event. The round stays for its results. */
  async purge(id: string): Promise<void> {
    await this.guarded(async () => {
      const round = await this.repo.getRound(id);
      if (!round) throw E.notFound("Pusingan tidak dijumpai");
      if (round.status === "lobby" || round.status === "open") throw E.invalidTransition("Tutup pusingan dahulu");
      await this.repo.clearRoundData(id);
      if (this.active?.id === id) {
        this.votersById = new Map();
        this.votersByStudent = new Map();
        this.votedBy = new Map();
        this.counts = new Map(this.candidates.map((c) => [c.id, 0]));
        this.dirty = true;
      }
    });
  }

  /** Called when the active round is deleted by an admin. */
  forget(id: string): void {
    if (this.active?.id === id) this.clearState();
  }

  /* ------------------------------------------------------------------ */
  /* voting (hot path)                                                   */
  /* ------------------------------------------------------------------ */

  async castVote(voterId: string, roundId: string, candidateId: string): Promise<Candidate> {
    const a = this.active;
    if (!a || a.id !== roundId || a.status !== "open") throw E.roundNotOpen();
    if (a.closesAt && this.now() >= Date.parse(a.closesAt)) {
      void this.close(a.id).catch(() => undefined);
      throw E.roundNotOpen();
    }
    if (this.votedBy.has(voterId)) throw E.alreadyVoted();
    const candidate = this.candidates.find((c) => c.id === candidateId);
    if (!candidate) throw E.validation("Calon tidak sah untuk pusingan ini");

    this.pending++;
    try {
      await this.repo.insertVote({ roundId, voterId, candidateId });
      // Update memory BEFORE pending-- so the close sequence's recount sees a consistent state.
      this.votedBy.set(voterId, candidateId);
      this.counts.set(candidateId, (this.counts.get(candidateId) ?? 0) + 1);
      this.dirty = true;
    } catch (err) {
      // The DB says this voter already voted (e.g. a concurrent duplicate request).
      // Memory learns the real choice on the next reconcile; never guess it here.
      if (err instanceof UniqueViolation) throw E.alreadyVoted();
      throw err;
    } finally {
      this.pending--;
    }
    return candidate;
  }

  private async drain(): Promise<void> {
    const deadline = this.now() + 10_000;
    while (this.pending > 0 && this.now() < deadline) await sleep(5);
  }

  /* ------------------------------------------------------------------ */
  /* timers + broadcasting                                               */
  /* ------------------------------------------------------------------ */

  private armCloseTimer(): void {
    if (this.closeTimer) clearTimeout(this.closeTimer);
    this.closeTimer = null;
    const a = this.active;
    if (!a || a.status !== "open" || !a.closesAt) return;
    const ms = Math.max(0, Date.parse(a.closesAt) - this.now());
    this.closeTimer = setTimeout(() => {
      const cur = this.active;
      if (cur && cur.id === a.id && cur.status === "open") {
        this.close(a.id).catch((e) => console.error("[auto-close]", (e as Error).message));
      }
    }, ms);
    this.closeTimer.unref?.();
  }

  private emitState(): void {
    if (this.active) this.bus.emit("state", this.statePayload(this.active));
  }

  /** Emit at most one tally per interval, and only if something changed. */
  flushTally(): void {
    if (!this.dirty || !this.active) return;
    this.dirty = false;
    this.bus.emit("tally", this.getTally());
  }

  private buildReveal(): RevealPayload {
    const sorted = [...this.candidates]
      .map((c) => ({ c, count: this.counts.get(c.id) ?? 0 }))
      .sort((x, y) => y.count - x.count || x.c.name.localeCompare(y.c.name));
    let rank = 0;
    let prev = -1;
    const ranking: RankingEntry[] = sorted.map((s, i) => {
      if (s.count !== prev) {
        rank = i + 1;
        prev = s.count;
      }
      return { candidateId: s.c.id, name: s.c.name, photoUrl: s.c.photoUrl, count: s.count, rank };
    });
    const tieAtTop = ranking.length > 1 && ranking[0]!.count === ranking[1]!.count;
    return { ranking, tieAtTop, totalVotes: this.totalVotes() };
  }
}
