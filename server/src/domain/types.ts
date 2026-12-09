export type Category = "azan" | "nasheed";
export type Status = "draft" | "lobby" | "open" | "closed" | "revealed";
export type Role = "voter" | "mod" | "admin";

export interface Round {
  id: string;
  title: string;
  category: Category;
  status: Status;
  joinCode: string;
  durationSeconds: number;
  openedAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  createdAt: string;
}

export interface Candidate {
  id: string;
  roundId: string;
  name: string;
  subtitle: string | null;
  photoUrl: string | null;
  sortOrder: number;
}

export interface Voter {
  id: string;
  roundId: string;
  fullName: string;
  studentId: string;
  extra: Record<string, string>;
  ipHash: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface Vote {
  id: string;
  roundId: string;
  voterId: string;
  candidateId: string;
  createdAt: string;
}

export interface RoundDTO {
  id: string;
  title: string;
  category: Category;
  status: Status;
  durationSeconds: number;
  closesAt: string | null;
  serverTime: string;
}

export interface CandidateDTO {
  id: string;
  name: string;
  subtitle: string | null;
  photoUrl: string | null;
  sortOrder: number;
}

export interface StatePayload {
  roundId: string;
  status: Status;
  closesAt: string | null;
  serverTime: string;
}

export interface TallyPayload {
  counts: Record<string, number>;
  total: number;
  joined: number;
}

export interface RankingEntry {
  candidateId: string;
  name: string;
  photoUrl: string | null;
  count: number;
  rank: number;
}

export interface RevealPayload {
  ranking: RankingEntry[];
  tieAtTop: boolean;
  totalVotes: number;
}

export interface AuthPayload {
  role: Role;
  voterId?: string;
  roundId?: string;
}
