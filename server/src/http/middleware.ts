import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import jwt from "jsonwebtoken";
import { z } from "zod";
import type { Config } from "../config.js";
import { AppError, E } from "../domain/errors.js";
import type { AuthPayload, Role } from "../domain/types.js";

/* ---------------------------- auth ---------------------------- */

export interface AuthedRequest extends Request {
  auth: AuthPayload;
}

export function signToken(secret: string, payload: AuthPayload, expiresIn: string): string {
  return jwt.sign(payload, secret, { algorithm: "HS256", expiresIn: expiresIn as jwt.SignOptions["expiresIn"] });
}

export function verifyToken(secret: string, token: string): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] }) as jwt.JwtPayload;
    const role = decoded.role as Role | undefined;
    if (role !== "voter" && role !== "mod" && role !== "admin") return null;
    if (role === "voter" && (typeof decoded.voterId !== "string" || typeof decoded.roundId !== "string")) return null;
    return { role, voterId: decoded.voterId, roundId: decoded.roundId };
  } catch {
    return null;
  }
}

export function authenticate(secret: string, roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization ?? "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return next(E.unauthorized());
    const auth = verifyToken(secret, token);
    if (!auth) return next(E.unauthorized("Sesi tamat. Sila log masuk semula."));
    if (!roles.includes(auth.role)) return next(E.forbidden());
    (req as AuthedRequest).auth = auth;
    next();
  };
}

/* ------------------------- validation ------------------------- */

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const issue = r.error.issues[0];
    const where = issue && issue.path.length ? `${issue.path.join(".")}: ` : "";
    throw E.validation(`${where}${issue?.message ?? "Input tidak sah"}`);
  }
  return r.data;
}

/** Express 4 does not catch rejected promises; this does. */
export const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** True when the request carries a cryptographically valid token (cheap HMAC check). */
export function hasValidToken(secret: string, req: Request): boolean {
  const header = req.headers.authorization ?? "";
  return header.startsWith("Bearer ") && verifyToken(secret, header.slice(7)) !== null;
}

/* ------------------------ rate limiting ------------------------ */

interface LimiterOptions {
  windowMs: number;
  limit: number;
  /** "ip" keys by client IP; "voter" keys by the authenticated voter id (falls back to IP). */
  by: "ip" | "voter";
  skipSuccessful?: boolean;
  /** Return true to exempt a request (e.g. it carries a valid token and has its own limits). */
  skip?: (req: Request) => boolean;
}

export function makeLimiter(config: Config, opts: LimiterOptions): RequestHandler {
  if (!config.rateLimit.enabled) return (_req, _res, next) => next();
  return rateLimit({
    windowMs: opts.windowMs,
    limit: opts.limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skipSuccessfulRequests: opts.skipSuccessful ?? false,
    skip: opts.skip,
    keyGenerator: (req) => {
      if (opts.by === "voter") {
        const id = (req as Partial<AuthedRequest>).auth?.voterId;
        if (id) return `v:${id}`;
      }
      return `ip:${ipKeyGenerator(req.ip ?? "0.0.0.0")}`;
    },
    handler: (_req, res) => {
      const err = E.rateLimited();
      res.status(429).json({ error: { code: err.code, message: err.message } });
    },
  });
}

/* ------------------------ error handling ------------------------ */

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(E.notFound("Laluan tidak dijumpai"));

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  const e = err as { type?: string; status?: number; code?: string; name?: string };
  if (e.type === "entity.too.large") {
    res.status(413).json({ error: { code: "VALIDATION", message: "Permintaan terlalu besar" } });
    return;
  }
  if (e.type === "entity.parse.failed" || err instanceof SyntaxError) {
    res.status(400).json({ error: { code: "VALIDATION", message: "JSON tidak sah" } });
    return;
  }
  if (e.name === "MulterError") {
    const msg = e.code === "LIMIT_FILE_SIZE" ? "Gambar terlalu besar (maksimum 1 MB)" : "Muat naik gagal";
    res.status(400).json({ error: { code: "VALIDATION", message: msg } });
    return;
  }
  console.error("[error]", err);
  res.status(500).json({ error: { code: "INTERNAL", message: "Ralat dalaman pelayan" } });
};
