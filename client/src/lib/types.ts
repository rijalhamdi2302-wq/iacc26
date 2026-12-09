export type Category = "azan" | "nasheed";
export type Status = "draft" | "lobby" | "open" | "closed" | "revealed";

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

export interface MeResponse {
  round: RoundDTO;
  hasVoted: boolean;
  votedCandidateName: string | null;
  candidates: CandidateDTO[];
}

export interface ModSnapshot {
  round: RoundDTO | null;
  joinCode?: string;
  candidates?: CandidateDTO[];
  counts?: Record<string, number>;
  total?: number;
  joined?: number;
  reveal?: RevealPayload | null;
}

export interface AdminRound {
  id: string;
  title: string;
  category: Category;
  status: Status;
  joinCode: string;
  durationSeconds: number;
  candidateCount: number;
  createdAt: string;
}

export interface AdminCandidate extends CandidateDTO {
  roundId: string;
}
