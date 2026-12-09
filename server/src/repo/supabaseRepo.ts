import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { E, UniqueViolation } from "../domain/errors.js";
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

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const PAGE = 1000;

/**
 * Postgres returns "2026-12-06T08:30:00.123456+00:00". Safari is picky about 6-digit fractions,
 * so every timestamp that leaves the repo is normalised to "2026-12-06T08:30:00.123Z".
 */
function iso(v: string | null): string | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? v : new Date(t).toISOString();
}

function mapRound(r: Row): Round {
  return {
    id: r.id,
    title: r.title,
    category: r.category,
    status: r.status,
    joinCode: r.join_code,
    durationSeconds: r.duration_seconds,
    openedAt: iso(r.opened_at),
    closesAt: iso(r.closes_at),
    closedAt: iso(r.closed_at),
    createdAt: iso(r.created_at) ?? r.created_at,
  };
}

function mapCandidate(r: Row): Candidate {
  return {
    id: r.id,
    roundId: r.round_id,
    name: r.name,
    subtitle: r.subtitle,
    photoUrl: r.photo_url,
    sortOrder: r.sort_order,
  };
}

function mapVoter(r: Row): Voter {
  return {
    id: r.id,
    roundId: r.round_id,
    fullName: r.full_name,
    studentId: r.student_id,
    extra: r.extra ?? {},
    ipHash: r.ip_hash,
    userAgent: r.user_agent,
    createdAt: iso(r.created_at) ?? r.created_at,
  };
}

function mapVote(r: Row): Vote {
  return {
    id: r.id,
    roundId: r.round_id,
    voterId: r.voter_id,
    candidateId: r.candidate_id,
    createdAt: iso(r.created_at) ?? r.created_at,
  };
}

function unwrap(res: { data: any; error: { code?: string; message: string; details?: string } | null }, what: string): any {
  if (res.error) {
    if (res.error.code === "23505") throw new UniqueViolation(what);
    console.error(`[supabase] ${what} failed:`, res.error.code, res.error.message);
    throw E.internal("Ralat pangkalan data");
  }
  return res.data;
}

export class SupabaseRepo implements Repo {
  private db: SupabaseClient;

  constructor(
    url: string,
    serviceKey: string,
    private readonly bucket: string,
  ) {
    this.db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async ping(): Promise<void> {
    unwrap(await this.db.from("rounds").select("id").limit(1), "ping");
  }

  /**
   * Boot-time check: every column this code reads/writes must exist.
   * Fails with a message that says exactly what to fix.
   */
  async verifySchema(): Promise<void> {
    const expected: Record<string, string> = {
      rounds: "id,title,category,status,join_code,duration_seconds,opened_at,closes_at,closed_at,created_at",
      candidates: "id,round_id,name,subtitle,photo_url,sort_order,created_at",
      voters: "id,round_id,full_name,student_id,extra,ip_hash,user_agent,created_at",
      votes: "id,round_id,voter_id,candidate_id,created_at",
    };
    const problems: string[] = [];
    for (const [table, cols] of Object.entries(expected)) {
      const { error } = await this.db.from(table).select(cols).limit(1);
      if (error) problems.push(`${table}: ${error.message}`);
    }
    const bucket = await this.db.storage.getBucket(this.bucket);
    if (bucket.error) problems.push(`storage bucket "${this.bucket}": ${bucket.error.message}`);
    if (problems.length) {
      throw new Error(
        "Supabase schema does not match. Run server/sql/reset.sql in the Supabase SQL Editor " +
          "(safe while there is no real data), and create the public bucket.\n  - " +
          problems.join("\n  - "),
      );
    }
  }

  async listRounds(): Promise<Round[]> {
    const data = unwrap(await this.db.from("rounds").select("*").order("created_at", { ascending: true }), "listRounds");
    return (data as Row[]).map(mapRound);
  }

  async getRound(id: string): Promise<Round | null> {
    const data = unwrap(await this.db.from("rounds").select("*").eq("id", id).maybeSingle(), "getRound");
    return data ? mapRound(data as Row) : null;
  }

  async createRound(input: NewRound): Promise<Round> {
    const data = unwrap(
      await this.db
        .from("rounds")
        .insert({
          title: input.title,
          category: input.category,
          duration_seconds: input.durationSeconds,
          join_code: input.joinCode,
        })
        .select("*")
        .single(),
      "createRound",
    );
    return mapRound(data as Row);
  }

  async updateRound(id: string, patch: RoundPatch): Promise<Round> {
    const row: Row = {};
    if (patch.title !== undefined) row.title = patch.title;
    if (patch.category !== undefined) row.category = patch.category;
    if (patch.status !== undefined) row.status = patch.status;
    if (patch.joinCode !== undefined) row.join_code = patch.joinCode;
    if (patch.durationSeconds !== undefined) row.duration_seconds = patch.durationSeconds;
    if (patch.openedAt !== undefined) row.opened_at = patch.openedAt;
    if (patch.closesAt !== undefined) row.closes_at = patch.closesAt;
    if (patch.closedAt !== undefined) row.closed_at = patch.closedAt;
    const data = unwrap(await this.db.from("rounds").update(row).eq("id", id).select("*").single(), "updateRound");
    return mapRound(data as Row);
  }

  async deleteRound(id: string): Promise<void> {
    unwrap(await this.db.from("rounds").delete().eq("id", id), "deleteRound");
  }

  async findLiveRound(): Promise<Round | null> {
    const data = unwrap(
      await this.db
        .from("rounds")
        .select("*")
        .in("status", ["lobby", "open", "closed"])
        .order("created_at", { ascending: false })
        .limit(1),
      "findLiveRound",
    );
    const rows = data as Row[];
    return rows[0] ? mapRound(rows[0]) : null;
  }

  async findLatestRevealed(): Promise<Round | null> {
    const data = unwrap(
      await this.db
        .from("rounds")
        .select("*")
        .eq("status", "revealed")
        .order("closed_at", { ascending: false, nullsFirst: false })
        .limit(1),
      "findLatestRevealed",
    );
    const rows = data as Row[];
    return rows[0] ? mapRound(rows[0]) : null;
  }

  async listCandidates(roundId: string): Promise<Candidate[]> {
    const data = unwrap(
      await this.db
        .from("candidates")
        .select("*")
        .eq("round_id", roundId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      "listCandidates",
    );
    return (data as Row[]).map(mapCandidate);
  }

  async getCandidate(id: string): Promise<Candidate | null> {
    const data = unwrap(await this.db.from("candidates").select("*").eq("id", id).maybeSingle(), "getCandidate");
    return data ? mapCandidate(data as Row) : null;
  }

  async createCandidate(input: NewCandidate): Promise<Candidate> {
    const data = unwrap(
      await this.db
        .from("candidates")
        .insert({
          round_id: input.roundId,
          name: input.name,
          subtitle: input.subtitle,
          sort_order: input.sortOrder,
        })
        .select("*")
        .single(),
      "createCandidate",
    );
    return mapCandidate(data as Row);
  }

  async updateCandidate(id: string, patch: CandidatePatch): Promise<Candidate> {
    const row: Row = {};
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.subtitle !== undefined) row.subtitle = patch.subtitle;
    if (patch.photoUrl !== undefined) row.photo_url = patch.photoUrl;
    if (patch.sortOrder !== undefined) row.sort_order = patch.sortOrder;
    const data = unwrap(await this.db.from("candidates").update(row).eq("id", id).select("*").single(), "updateCandidate");
    return mapCandidate(data as Row);
  }

  async deleteCandidate(id: string): Promise<void> {
    unwrap(await this.db.from("candidates").delete().eq("id", id), "deleteCandidate");
  }

  async reorderCandidates(roundId: string, orderedIds: string[]): Promise<void> {
    await Promise.all(
      orderedIds.map(async (id, i) => {
        unwrap(
          await this.db.from("candidates").update({ sort_order: i }).eq("id", id).eq("round_id", roundId),
          "reorderCandidates",
        );
      }),
    );
  }

  private async pageAll(table: string, roundId: string, what: string): Promise<Row[]> {
    const out: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const data = unwrap(
        await this.db
          .from(table)
          .select("*")
          .eq("round_id", roundId)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + PAGE - 1),
        what,
      );
      const rows = data as Row[];
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    return out;
  }

  async listVoters(roundId: string): Promise<Voter[]> {
    return (await this.pageAll("voters", roundId, "listVoters")).map(mapVoter);
  }

  async findVoter(roundId: string, studentId: string): Promise<Voter | null> {
    const data = unwrap(
      await this.db.from("voters").select("*").eq("round_id", roundId).eq("student_id", studentId).maybeSingle(),
      "findVoter",
    );
    return data ? mapVoter(data as Row) : null;
  }

  async createVoter(input: NewVoter): Promise<Voter> {
    const data = unwrap(
      await this.db
        .from("voters")
        .insert({
          round_id: input.roundId,
          full_name: input.fullName,
          student_id: input.studentId,
          extra: input.extra,
          ip_hash: input.ipHash,
          user_agent: input.userAgent,
        })
        .select("*")
        .single(),
      "voters_round_student",
    );
    return mapVoter(data as Row);
  }

  async listVotes(roundId: string): Promise<Vote[]> {
    return (await this.pageAll("votes", roundId, "listVotes")).map(mapVote);
  }

  async insertVote(input: NewVote): Promise<Vote> {
    const data = unwrap(
      await this.db
        .from("votes")
        .insert({
          round_id: input.roundId,
          voter_id: input.voterId,
          candidate_id: input.candidateId,
        })
        .select("*")
        .single(),
      "votes_round_voter",
    );
    return mapVote(data as Row);
  }

  async clearRoundData(roundId: string): Promise<void> {
    unwrap(await this.db.from("votes").delete().eq("round_id", roundId), "clearVotes");
    unwrap(await this.db.from("voters").delete().eq("round_id", roundId), "clearVoters");
  }

  async uploadPhoto(key: string, data: Buffer, contentType: string): Promise<string> {
    const { error } = await this.db.storage.from(this.bucket).upload(key, data, { contentType, upsert: true });
    if (error) {
      console.error("[supabase] upload failed:", error.message);
      throw E.internal("Gagal memuat naik gambar");
    }
    return this.db.storage.from(this.bucket).getPublicUrl(key).data.publicUrl;
  }
}
