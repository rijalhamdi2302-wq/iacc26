import type { Candidate, Category, Round, Vote, Voter } from "../domain/types.js";

export interface NewRound {
  title: string;
  category: Category;
  durationSeconds: number;
  joinCode: string;
}

export type RoundPatch = Partial<Omit<Round, "id" | "createdAt">>;

export interface NewCandidate {
  roundId: string;
  name: string;
  subtitle: string | null;
  sortOrder: number;
}

export type CandidatePatch = Partial<Pick<Candidate, "name" | "subtitle" | "photoUrl" | "sortOrder">>;

export interface NewVoter {
  roundId: string;
  fullName: string;
  studentId: string;
  extra: Record<string, string>;
  ipHash: string | null;
  userAgent: string | null;
}

export interface NewVote {
  roundId: string;
  voterId: string;
  candidateId: string;
}

/**
 * Storage abstraction. Implementations MUST throw UniqueViolation from
 * createVoter / insertVote when the (round, student) / (round, voter) pair already exists.
 */
export interface Repo {
  ping(): Promise<void>;
  /** Optional boot-time check that the database matches the expected schema. */
  verifySchema?(): Promise<void>;

  listRounds(): Promise<Round[]>;
  getRound(id: string): Promise<Round | null>;
  createRound(input: NewRound): Promise<Round>;
  updateRound(id: string, patch: RoundPatch): Promise<Round>;
  deleteRound(id: string): Promise<void>;
  /** A round in lobby / open / closed (at most one is expected). */
  findLiveRound(): Promise<Round | null>;
  /** Most recently closed round that has been revealed. */
  findLatestRevealed(): Promise<Round | null>;

  listCandidates(roundId: string): Promise<Candidate[]>;
  getCandidate(id: string): Promise<Candidate | null>;
  createCandidate(input: NewCandidate): Promise<Candidate>;
  updateCandidate(id: string, patch: CandidatePatch): Promise<Candidate>;
  deleteCandidate(id: string): Promise<void>;
  reorderCandidates(roundId: string, orderedIds: string[]): Promise<void>;

  listVoters(roundId: string): Promise<Voter[]>;
  findVoter(roundId: string, studentId: string): Promise<Voter | null>;
  createVoter(input: NewVoter): Promise<Voter>;

  listVotes(roundId: string): Promise<Vote[]>;
  insertVote(input: NewVote): Promise<Vote>;

  /** Delete all votes and voters of a round. */
  clearRoundData(roundId: string): Promise<void>;

  /** Store an image and return a URL the browser can load. */
  uploadPhoto(key: string, data: Buffer, contentType: string): Promise<string>;
}
