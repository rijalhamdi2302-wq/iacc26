import { Router } from "express";
import { z } from "zod";
import { E } from "../../domain/errors.js";
import { safeEqual } from "../../util/misc.js";
import type { Deps } from "../deps.js";
import { makeLimiter, parse, signToken, wrap } from "../middleware.js";

const loginSchema = z.object({
  role: z.enum(["mod", "admin"]),
  password: z.string().min(1).max(200),
});

export function publicRoutes({ config, repo, rounds }: Deps): Router {
  const r = Router();

  r.get(
    "/health",
    wrap(async (req, res) => {
      // ?deep=1 also checks the database (use for manual checks, not for the keep-alive ping).
      if (req.query.deep === "1") await repo.ping();
      res.json({ ok: true, time: new Date().toISOString() });
    }),
  );

  // Helps verify on the real host that every phone really gets its own IP.
  r.get("/whoami", (req, res) => {
    res.json({ ip: req.ip, forwardedFor: req.headers["x-forwarded-for"] ?? null, trustProxy: config.trustProxy });
  });

  r.get("/rounds/active", (_req, res) => {
    const a = rounds.getActive();
    res.json({ round: a ? rounds.toDTO(a) : null });
  });

  r.post(
    "/auth/login",
    makeLimiter(config, { windowMs: 15 * 60_000, limit: config.rateLimit.loginPer15MinIp, by: "ip", skipSuccessful: true }),
    wrap(async (req, res) => {
      const { role, password } = parse(loginSchema, req.body);
      const expected = role === "admin" ? config.adminPassword : config.modPassword;
      if (!safeEqual(password, expected)) throw E.unauthorized("Kata laluan salah");
      res.json({ token: signToken(config.jwtSecret, { role }, "12h"), role });
    }),
  );

  return r;
}
