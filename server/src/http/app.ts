import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";
import type { Deps } from "./deps.js";
import { errorHandler, hasValidToken, makeLimiter, notFoundHandler } from "./middleware.js";
import { adminRoutes } from "./routes/admin.js";
import { modRoutes } from "./routes/mod.js";
import { publicRoutes } from "./routes/public.js";
import { voterRoutes } from "./routes/voter.js";

export function createApp(deps: Deps): Express {
  const { config } = deps;
  const app = express();

  // Render (and most hosts) sit behind a reverse proxy. Without this every user shares one IP.
  app.set("trust proxy", config.trustProxy);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, cb) => {
        // No Origin header = curl / server-to-server / same-origin: allow.
        if (!origin || config.clientOrigins.includes(origin)) return cb(null, true);
        cb(null, false);
      },
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: "10kb" }));
  // Per-IP ceiling for requests WITHOUT a valid token. Authenticated phones are exempt here and
  // are limited per voter instead, because hundreds of phones can legitimately share one IP.
  app.use(
    makeLimiter(config, {
      windowMs: 60_000,
      limit: config.rateLimit.globalPerMinIp,
      by: "ip",
      skip: (req) => hasValidToken(config.jwtSecret, req),
    }),
  );

  app.use("/api", publicRoutes(deps));
  app.use("/api", voterRoutes(deps));
  app.use("/api/mod", modRoutes(deps));
  app.use("/api/admin", adminRoutes(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
