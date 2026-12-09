import type { IncomingHttpHeaders, Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import type { Config } from "../config.js";
import type { AuthPayload, RevealPayload, StatePayload, TallyPayload } from "../domain/types.js";
import { verifyToken } from "../http/middleware.js";
import type { RoundService } from "../services/roundService.js";

interface SocketDeps {
  config: Config;
  rounds: RoundService;
}

/** Same IP rule Express uses with `trust proxy = hops`. */
export function clientIp(headers: IncomingHttpHeaders, address: string, hops: number): string {
  const xff = headers["x-forwarded-for"];
  const raw = Array.isArray(xff) ? xff.join(",") : xff;
  if (hops > 0 && raw) {
    const parts = raw.split(",").map((s) => s.trim()).filter(Boolean);
    if (parts.length) return parts[Math.max(0, parts.length - hops)]!;
  }
  return address;
}

const audienceRoom = (roundId: string) => `audience:${roundId}`;

export function attachSocket(httpServer: HttpServer, { config, rounds }: SocketDeps): Server {
  const io = new Server(httpServer, {
    cors: { origin: config.clientOrigins, methods: ["GET", "POST"] },
    transports: ["websocket", "polling"],
    pingInterval: 25_000,
    pingTimeout: 30_000,
    maxHttpBufferSize: 10 * 1024,
    connectTimeout: 15_000,
  });

  const perIp = new Map<string, number>();
  const voterSocket = new Map<string, string>(); // voterId -> socket.id

  io.use((socket, next) => {
    if (io.engine.clientsCount > config.maxSockets) return next(new Error("server_busy"));
    const token = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string") return next(new Error("unauthorized"));
    const auth = verifyToken(config.jwtSecret, token);
    if (!auth) return next(new Error("unauthorized"));
    const ip = clientIp(socket.handshake.headers, socket.handshake.address, config.trustProxy);
    if ((perIp.get(ip) ?? 0) >= config.maxSocketsPerIp) return next(new Error("too_many_connections"));
    socket.data.auth = auth;
    socket.data.ip = ip;
    next();
  });

  io.on("connection", (socket: Socket) => {
    const auth = socket.data.auth as AuthPayload;
    const ip = socket.data.ip as string;
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);

    // Clients never send commands over the socket. Anything noisy gets dropped.
    let events = 0;
    const reset = setInterval(() => (events = 0), 1000);
    socket.onAny(() => {
      if (++events > 30) socket.disconnect(true);
    });

    const active = rounds.getActive();
    if (auth.role === "voter") {
      const voterId = auth.voterId!;
      const previous = voterSocket.get(voterId);
      if (previous && previous !== socket.id) io.sockets.sockets.get(previous)?.disconnect(true);
      voterSocket.set(voterId, socket.id);
      void socket.join(audienceRoom(auth.roundId!));
      if (active && active.id === auth.roundId) socket.emit("round:state", rounds.statePayload(active));
    } else {
      void socket.join("mod");
      if (active) {
        socket.emit("round:state", rounds.statePayload(active));
        socket.emit("tally", rounds.getTally());
        const reveal = rounds.getReveal();
        if (reveal) socket.emit("reveal", reveal);
      }
    }

    socket.on("disconnect", () => {
      clearInterval(reset);
      const n = (perIp.get(ip) ?? 1) - 1;
      if (n <= 0) perIp.delete(ip);
      else perIp.set(ip, n);
      if (auth.role === "voter" && voterSocket.get(auth.voterId!) === socket.id) voterSocket.delete(auth.voterId!);
    });
  });

  rounds.bus.on("state", (p: StatePayload) => {
    io.to(audienceRoom(p.roundId)).to("mod").emit("round:state", p);
  });
  rounds.bus.on("tally", (p: TallyPayload) => {
    io.to("mod").emit("tally", p);
  });
  rounds.bus.on("reveal", (p: RevealPayload) => {
    io.to("mod").emit("reveal", p);
  });

  return io;
}
