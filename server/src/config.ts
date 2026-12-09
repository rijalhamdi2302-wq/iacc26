import { z } from "zod";

const bool = (def: boolean) =>
  z
    .enum(["true", "false"])
    .default(def ? "true" : "false")
    .transform((v) => v === "true");

const int = (def: number) => z.coerce.number().int().min(0).default(def);

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CLIENT_ORIGIN: z.string().min(1, "CLIENT_ORIGIN is required"),
    JWT_SECRET: z.string().min(16, "JWT_SECRET must be at least 16 characters"),
    ADMIN_PASSWORD: z.string().min(4, "ADMIN_PASSWORD is required"),
    MOD_PASSWORD: z.string().min(4, "MOD_PASSWORD is required"),
    IP_SALT: z.string().default("iacc26-salt"),

    DATA_BACKEND: z.enum(["supabase", "memory"]).default("supabase"),
    SUPABASE_URL: z.string().optional(),
    SUPABASE_SERVICE_KEY: z.string().optional(),
    SUPABASE_BUCKET: z.string().default("candidate-photos"),
    MEMORY_LATENCY_MS: int(0),

    TURNSTILE_ENABLED: bool(false),
    TURNSTILE_SECRET: z.string().optional(),

    TRUST_PROXY: int(1),
    RATE_LIMIT_ENABLED: bool(true),
    // Per-IP ceilings only apply to traffic WITHOUT a valid token (login, register, junk requests).
    // Phones on shared venue WiFi / carrier NAT look like one IP, so these must stay generous.
    GLOBAL_PER_MIN_IP: int(600),
    REGISTER_PER_10MIN_IP: int(800),
    VOTE_PER_MIN_VOTER: int(5),
    VOTE_PER_MIN_IP: int(5000),
    MAX_VOTERS: int(700),
    ME_PER_MIN_VOTER: int(40),
    LOGIN_PER_15MIN_IP: int(5),

    MAX_SOCKETS: int(700),
    MAX_SOCKETS_PER_IP: int(700),
  })
  .superRefine((v, ctx) => {
    if (v.DATA_BACKEND === "supabase") {
      if (!v.SUPABASE_URL)
        ctx.addIssue({ code: "custom", path: ["SUPABASE_URL"], message: "SUPABASE_URL is required when DATA_BACKEND=supabase" });
      if (!v.SUPABASE_SERVICE_KEY)
        ctx.addIssue({ code: "custom", path: ["SUPABASE_SERVICE_KEY"], message: "SUPABASE_SERVICE_KEY is required when DATA_BACKEND=supabase" });
    }
    if (v.TURNSTILE_ENABLED && !v.TURNSTILE_SECRET) {
      ctx.addIssue({ code: "custom", path: ["TURNSTILE_SECRET"], message: "TURNSTILE_SECRET is required when TURNSTILE_ENABLED=true" });
    }
  });

export interface Config {
  nodeEnv: "development" | "production" | "test";
  port: number;
  clientOrigins: string[];
  jwtSecret: string;
  adminPassword: string;
  modPassword: string;
  ipSalt: string;
  dataBackend: "supabase" | "memory";
  supabaseUrl: string;
  supabaseServiceKey: string;
  supabaseBucket: string;
  memoryLatencyMs: number;
  turnstileEnabled: boolean;
  turnstileSecret: string;
  trustProxy: number;
  rateLimit: {
    enabled: boolean;
    globalPerMinIp: number;
    registerPer10MinIp: number;
    votePerMinVoter: number;
    votePerMinIp: number;
    mePerMinVoter: number;
    loginPer15MinIp: number;
  };
  maxSockets: number;
  maxSocketsPerIp: number;
  /** Hard ceiling on registrations per round (blocks bot floods). */
  maxVoters: number;
}

/**
 * Parse and validate environment variables. Called once from index.ts
 * (after the env file is loaded) or directly by tests. Never reads env at import time.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const r = schema.safeParse(env);
  if (!r.success) {
    const lines = r.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join("\n")}`);
  }
  const v = r.data;
  return {
    nodeEnv: v.NODE_ENV,
    port: v.PORT,
    clientOrigins: v.CLIENT_ORIGIN.split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean),
    jwtSecret: v.JWT_SECRET,
    adminPassword: v.ADMIN_PASSWORD,
    modPassword: v.MOD_PASSWORD,
    ipSalt: v.IP_SALT,
    dataBackend: v.DATA_BACKEND,
    supabaseUrl: v.SUPABASE_URL ?? "",
    supabaseServiceKey: v.SUPABASE_SERVICE_KEY ?? "",
    supabaseBucket: v.SUPABASE_BUCKET,
    memoryLatencyMs: v.MEMORY_LATENCY_MS,
    turnstileEnabled: v.TURNSTILE_ENABLED,
    turnstileSecret: v.TURNSTILE_SECRET ?? "",
    trustProxy: v.TRUST_PROXY,
    rateLimit: {
      enabled: v.RATE_LIMIT_ENABLED,
      globalPerMinIp: v.GLOBAL_PER_MIN_IP,
      registerPer10MinIp: v.REGISTER_PER_10MIN_IP,
      votePerMinVoter: v.VOTE_PER_MIN_VOTER,
      votePerMinIp: v.VOTE_PER_MIN_IP,
      mePerMinVoter: v.ME_PER_MIN_VOTER,
      loginPer15MinIp: v.LOGIN_PER_15MIN_IP,
    },
    maxSockets: v.MAX_SOCKETS,
    maxSocketsPerIp: v.MAX_SOCKETS_PER_IP,
    maxVoters: v.MAX_VOTERS,
  };
}
