import { Router } from "express";
import { z } from "zod";
import { E } from "../../domain/errors.js";
import type { Round } from "../../domain/types.js";
import type { Deps } from "../deps.js";
import { authenticate, parse, wrap } from "../middleware.js";

const openSchema = z.object({ durationSeconds: z.number().int().min(10).max(14400).optional() }).optional();
const extendSchema = z.object({ seconds: z.number().int().min(10).max(3600) });

export function modRoutes({ config, repo, rounds }: Deps): Router {
  const r = Router();
  r.use(authenticate(config.jwtSecret, ["mod", "admin"]));

  const view = (round: Round) => ({ round: rounds.toDTO(round), joinCode: round.joinCode });

  /** Everything the projector needs to (re)build its screen after a refresh. */
  r.get("/round", (_req, res) => {
    const a = rounds.getActive();
    if (!a) {
      res.json({ round: null });
      return;
    }
    res.json({
      ...view(a),
      candidates: rounds.candidateDTOs(),
      ...rounds.getTally(),
      reveal: rounds.getReveal(),
    });
  });

  /** Rounds the moderator can open into the lobby. */
  r.get(
    "/rounds",
    wrap(async (_req, res) => {
      const all = await repo.listRounds();
      res.json({
        rounds: all.map((x) => ({ id: x.id, title: x.title, category: x.category, status: x.status })),
      });
    }),
  );

  r.get("/rounds/:id/tally", (req, res) => {
    const a = rounds.getActive();
    if (!a || a.id !== req.params.id) throw E.notFound("Pusingan bukan pusingan aktif");
    res.json(rounds.getTally());
  });

  r.post(
    "/rounds/:id/lobby",
    wrap(async (req, res) => {
      res.json(view(await rounds.toLobby(req.params.id!)));
    }),
  );

  r.post(
    "/rounds/:id/open",
    wrap(async (req, res) => {
      const body = parse(openSchema, req.body && Object.keys(req.body).length ? req.body : undefined);
      res.json(view(await rounds.open(req.params.id!, body?.durationSeconds)));
    }),
  );

  r.post(
    "/rounds/:id/close",
    wrap(async (req, res) => {
      res.json(view(await rounds.close(req.params.id!)));
    }),
  );

  r.post(
    "/rounds/:id/extend",
    wrap(async (req, res) => {
      const { seconds } = parse(extendSchema, req.body);
      res.json(view(await rounds.extend(req.params.id!, seconds)));
    }),
  );

  r.post(
    "/rounds/:id/reveal",
    wrap(async (req, res) => {
      const out = await rounds.reveal(req.params.id!);
      res.json({ ...view(out.round), reveal: out.reveal });
    }),
  );

  r.post("/rounds/:id/replay", (req, res) => {
    res.json({ reveal: rounds.replayReveal(req.params.id!) });
  });

  r.post(
    "/rounds/:id/rotate-code",
    wrap(async (req, res) => {
      res.json(view(await rounds.rotateCode(req.params.id!)));
    }),
  );

  return r;
}
