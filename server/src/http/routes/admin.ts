import { Router, type Request } from "express";
import multer from "multer";
import { z } from "zod";
import { E } from "../../domain/errors.js";
import type { Round } from "../../domain/types.js";
import { generateJoinCode, sniffImage, toCsv } from "../../util/misc.js";
import type { Deps } from "../deps.js";
import { authenticate, parse, wrap } from "../middleware.js";

const MAX_CANDIDATES = 40;

const createRoundSchema = z.object({
  title: z.string().trim().min(2, "Tajuk terlalu pendek").max(100),
  category: z.enum(["azan", "nasheed"]),
  durationSeconds: z.number().int().min(10).max(14400).default(1800),
});
const patchRoundSchema = z.object({
  title: z.string().trim().min(2).max(100).optional(),
  category: z.enum(["azan", "nasheed"]).optional(),
  durationSeconds: z.number().int().min(10).max(14400).optional(),
});
const createCandidateSchema = z.object({
  name: z.string().trim().min(1, "Nama diperlukan").max(80),
  subtitle: z.string().trim().max(120).nullish(),
});
const patchCandidateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  subtitle: z.string().trim().max(120).nullable().optional(),
});
const orderSchema = z.object({ ids: z.array(z.uuid()).min(1).max(MAX_CANDIDATES) });
const confirmSchema = (word: string) => z.object({ confirm: z.literal(word, { error: `Taip ${word} untuk sahkan` }) });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });

export function adminRoutes({ config, repo, rounds }: Deps): Router {
  const r = Router();
  r.use(authenticate(config.jwtSecret, ["admin"]));

  const param = (req: Request, name: string): string => String(req.params[name] ?? "");

  const getRound = async (id: string): Promise<Round> => {
    const round = await repo.getRound(id);
    if (!round) throw E.notFound("Pusingan tidak dijumpai");
    return round;
  };

  /** Candidates may only change before voting opens. */
  const editableRound = async (id: string): Promise<Round> => {
    const round = await getRound(id);
    if (round.status !== "draft" && round.status !== "lobby")
      throw E.invalidTransition("Calon hanya boleh diubah sebelum undian dibuka");
    return round;
  };

  /* ---------------------------- rounds ---------------------------- */

  r.get(
    "/rounds",
    wrap(async (_req, res) => {
      const list = await repo.listRounds();
      const withCounts = await Promise.all(
        list.map(async (x) => ({ ...x, candidateCount: (await repo.listCandidates(x.id)).length })),
      );
      res.json({ rounds: withCounts });
    }),
  );

  r.post(
    "/rounds",
    wrap(async (req, res) => {
      const body = parse(createRoundSchema, req.body);
      const round = await repo.createRound({ ...body, joinCode: generateJoinCode() });
      res.status(201).json({ round });
    }),
  );

  r.patch(
    "/rounds/:id",
    wrap(async (req, res) => {
      const round = await getRound(param(req, "id"));
      if (round.status !== "draft") throw E.invalidTransition("Hanya pusingan draf boleh diubah");
      const patch = parse(patchRoundSchema, req.body);
      res.json({ round: await repo.updateRound(round.id, patch) });
    }),
  );

  r.delete(
    "/rounds/:id",
    wrap(async (req, res) => {
      const round = await getRound(param(req, "id"));
      if (round.status !== "draft" && round.status !== "revealed")
        throw E.invalidTransition("Hanya pusingan draf atau yang sudah tamat boleh dipadam");
      await repo.deleteRound(round.id);
      rounds.forget(round.id);
      res.json({ ok: true });
    }),
  );

  /* -------------------------- candidates -------------------------- */

  r.get(
    "/rounds/:id/candidates",
    wrap(async (req, res) => {
      const round = await getRound(param(req, "id"));
      res.json({ candidates: await repo.listCandidates(round.id) });
    }),
  );

  r.post(
    "/rounds/:id/candidates",
    wrap(async (req, res) => {
      const round = await editableRound(param(req, "id"));
      const body = parse(createCandidateSchema, req.body);
      const existing = await repo.listCandidates(round.id);
      if (existing.length >= MAX_CANDIDATES) throw E.conflict(`Maksimum ${MAX_CANDIDATES} calon`);
      const sortOrder = existing.reduce((m, c) => Math.max(m, c.sortOrder), -1) + 1;
      const candidate = await repo.createCandidate({
        roundId: round.id,
        name: body.name,
        subtitle: body.subtitle || null,
        sortOrder,
      });
      await rounds.refreshCandidates(round.id);
      res.status(201).json({ candidate });
    }),
  );

  r.put(
    "/rounds/:id/candidates/order",
    wrap(async (req, res) => {
      const round = await editableRound(param(req, "id"));
      const { ids } = parse(orderSchema, req.body);
      await repo.reorderCandidates(round.id, ids);
      await rounds.refreshCandidates(round.id);
      res.json({ candidates: await repo.listCandidates(round.id) });
    }),
  );

  const loadCandidate = async (id: string) => {
    const c = await repo.getCandidate(id);
    if (!c) throw E.notFound("Calon tidak dijumpai");
    await editableRound(c.roundId);
    return c;
  };

  r.patch(
    "/candidates/:id",
    wrap(async (req, res) => {
      const c = await loadCandidate(param(req, "id"));
      const patch = parse(patchCandidateSchema, req.body);
      const updated = await repo.updateCandidate(c.id, patch);
      await rounds.refreshCandidates(c.roundId);
      res.json({ candidate: updated });
    }),
  );

  r.delete(
    "/candidates/:id",
    wrap(async (req, res) => {
      const c = await loadCandidate(param(req, "id"));
      await repo.deleteCandidate(c.id);
      await rounds.refreshCandidates(c.roundId);
      res.json({ ok: true });
    }),
  );

  r.post(
    "/candidates/:id/photo",
    upload.single("file"),
    wrap(async (req, res) => {
      const c = await loadCandidate(param(req, "id"));
      const file = req.file;
      if (!file) throw E.validation("Tiada fail dihantar");
      const type = sniffImage(file.buffer);
      if (!type) throw E.validation("Format gambar tidak disokong (JPEG, PNG atau WebP sahaja)");
      const key = `${c.roundId}/${c.id}-${Date.now()}.${type.ext}`;
      const url = await repo.uploadPhoto(key, file.buffer, type.mime);
      const updated = await repo.updateCandidate(c.id, { photoUrl: url });
      await rounds.refreshCandidates(c.roundId);
      res.json({ candidate: updated });
    }),
  );

  /* ------------------------ export / reset ------------------------ */

  r.get(
    "/rounds/:id/export",
    wrap(async (req, res) => {
      const round = await getRound(param(req, "id"));
      const type = String(req.query.type ?? "results");
      const [candidates, votes, voters] = await Promise.all([
        repo.listCandidates(round.id),
        repo.listVotes(round.id),
        repo.listVoters(round.id),
      ]);
      const slug = round.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "round";
      let csv: string;

      if (type === "results") {
        const counts = new Map<string, number>();
        for (const v of votes) counts.set(v.candidateId, (counts.get(v.candidateId) ?? 0) + 1);
        const sorted = candidates
          .map((c) => ({ c, n: counts.get(c.id) ?? 0 }))
          .sort((a, b) => b.n - a.n || a.c.name.localeCompare(b.c.name));
        let rank = 0;
        let prev = -1;
        csv = toCsv([
          ["Kedudukan", "Calon", "Undian"],
          ...sorted.map((s, i) => {
            if (s.n !== prev) {
              rank = i + 1;
              prev = s.n;
            }
            return [rank, s.c.name, s.n];
          }),
          ["", "JUMLAH", votes.length],
        ]);
      } else if (type === "voters") {
        const voted = new Set(votes.map((v) => v.voterId));
        csv = toCsv([
          ["Nama", "ID", "Fakulti", "Daftar pada", "Sudah mengundi"],
          ...voters.map((v) => [v.fullName, v.studentId, v.extra.fakulti ?? "", v.createdAt, voted.has(v.id) ? "ya" : "tidak"]),
        ]);
      } else if (type === "audit") {
        // Links each voter to their choice. Needs an explicit confirmation.
        if (req.query.confirm !== "audit") throw E.validation("Tambah confirm=audit untuk eksport penuh");
        const byVoter = new Map(voters.map((v) => [v.id, v]));
        const byCand = new Map(candidates.map((c) => [c.id, c]));
        csv = toCsv([
          ["Masa", "Nama", "ID", "Calon"],
          ...votes.map((v) => [v.createdAt, byVoter.get(v.voterId)?.fullName, byVoter.get(v.voterId)?.studentId, byCand.get(v.candidateId)?.name]),
        ]);
      } else {
        throw E.validation("type mesti results, voters atau audit");
      }

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${slug}-${type}.csv"`);
      res.send("﻿" + csv);
    }),
  );

  r.post(
    "/rounds/:id/reset",
    wrap(async (req, res) => {
      parse(confirmSchema("RESET"), req.body);
      const round = await rounds.reset(param(req, "id"));
      res.json({ round: rounds.toDTO(round), joinCode: round.joinCode });
    }),
  );

  r.post(
    "/rounds/:id/purge",
    wrap(async (req, res) => {
      parse(confirmSchema("PURGE"), req.body);
      await rounds.purge(param(req, "id"));
      res.json({ ok: true });
    }),
  );

  return r;
}
