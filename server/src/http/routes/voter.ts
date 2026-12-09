import { Router } from "express";
import { z } from "zod";
import { E } from "../../domain/errors.js";
import { hashIp, verifyTurnstile } from "../../util/misc.js";
import type { Deps } from "../deps.js";
import { authenticate, makeLimiter, parse, signToken, wrap, type AuthedRequest } from "../middleware.js";

const NAME_RE = /^[\p{L}\p{M}0-9 .,'’\-\/@()]+$/u;
const ID_RE = /^[A-Za-z0-9._\/\-]+$/;

const registerSchema = z.object({
  joinCode: z.string().min(1, "Kod sertai diperlukan").max(20),
  fullName: z
    .string()
    .trim()
    .min(2, "Nama terlalu pendek")
    .max(60, "Nama terlalu panjang")
    .regex(NAME_RE, "Nama mengandungi aksara tidak sah"),
  studentId: z
    .string()
    .trim()
    .min(3, "ID terlalu pendek")
    .max(24, "ID terlalu panjang")
    .regex(ID_RE, "ID hanya boleh huruf, nombor dan . _ / -"),
  faculty: z
    .string("Fakulti diperlukan")
    .trim()
    .min(2, "Fakulti terlalu pendek")
    .max(80, "Fakulti terlalu panjang")
    .regex(NAME_RE, "Fakulti mengandungi aksara tidak sah"),
  turnstileToken: z.string().max(4096).optional(),
});

const voteSchema = z.object({ candidateId: z.uuid("Calon tidak sah") });

export function voterRoutes(deps: Deps): Router {
  const { config, repo, rounds, voters } = deps;
  const r = Router();
  const rl = config.rateLimit;
  const voterAuth = authenticate(config.jwtSecret, ["voter"]);

  r.post(
    "/voter/register",
    makeLimiter(config, { windowMs: 10 * 60_000, limit: rl.registerPer10MinIp, by: "ip" }),
    wrap(async (req, res) => {
      const body = parse(registerSchema, req.body);
      if (config.turnstileEnabled) {
        const ok = body.turnstileToken ? await verifyTurnstile(config.turnstileSecret, body.turnstileToken, req.ip) : false;
        if (!ok) throw E.turnstile();
      }
      const ipHash = hashIp(req.ip ?? "unknown", config.ipSalt);
      const { voter, round } = await voters.register(
        { joinCode: body.joinCode, fullName: body.fullName, studentId: body.studentId, extra: { fakulti: body.faculty } },
        ipHash,
        req.get("user-agent") ?? null,
      );
      const token = signToken(config.jwtSecret, { role: "voter", voterId: voter.id, roundId: round.id }, "12h");
      res.json({ token, round: rounds.toDTO(round), hasVoted: rounds.hasVoted(voter.id).voted });
    }),
  );

  r.get(
    "/voter/me",
    voterAuth,
    makeLimiter(config, { windowMs: 60_000, limit: rl.mePerMinVoter, by: "voter" }),
    wrap(async (req, res) => {
      const auth = (req as AuthedRequest).auth;
      const active = rounds.getActive();

      if (active && active.id === auth.roundId) {
        const { voted, candidate } = rounds.hasVoted(auth.voterId!);
        // Candidates are sent during lobby too, so phones can preload photos before voting opens.
        const showCandidates = active.status === "lobby" || active.status === "open";
        res.json({
          round: rounds.toDTO(active),
          hasVoted: voted,
          votedCandidateName: candidate?.name ?? null,
          candidates: showCandidates ? rounds.candidateDTOs() : [],
        });
        return;
      }

      // Token belongs to a round that is no longer the active one.
      const old = await repo.getRound(auth.roundId!);
      if (!old) throw E.unauthorized("Sesi tamat. Sila daftar semula.");
      const votes = await repo.listVotes(old.id);
      const mine = votes.find((v) => v.voterId === auth.voterId);
      const cand = mine ? await repo.getCandidate(mine.candidateId) : null;
      res.json({
        round: rounds.toDTO({ ...old, status: old.status === "draft" ? "closed" : old.status }),
        hasVoted: Boolean(mine),
        votedCandidateName: cand?.name ?? null,
        candidates: [],
      });
    }),
  );

  r.post(
    "/vote",
    voterAuth,
    makeLimiter(config, { windowMs: 60_000, limit: rl.votePerMinVoter, by: "voter" }),
    makeLimiter(config, { windowMs: 60_000, limit: rl.votePerMinIp, by: "ip" }),
    wrap(async (req, res) => {
      const auth = (req as AuthedRequest).auth;
      const { candidateId } = parse(voteSchema, req.body);
      const candidate = await rounds.castVote(auth.voterId!, auth.roundId!, candidateId);
      res.json({ ok: true, candidateName: candidate.name });
    }),
  );

  return r;
}
