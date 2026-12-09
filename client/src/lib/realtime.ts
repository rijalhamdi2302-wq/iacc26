import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_BASE } from "./api";

/* ------------------------- server clock ------------------------- */

let offsetMs = 0;

/** Remember how far the server clock is from this device's clock. */
export function syncServerTime(serverTimeIso: string): void {
  const t = Date.parse(serverTimeIso);
  if (!Number.isNaN(t)) offsetMs = t - Date.now();
}

export const serverNow = () => Date.now() + offsetMs;

/** Whole seconds left until closesAt (never negative), ticking 4x per second. */
export function useCountdown(closesAt: string | null | undefined, active: boolean): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!closesAt || !active) {
      setLeft(null);
      return;
    }
    const target = Date.parse(closesAt);
    const tick = () => setLeft(Math.max(0, Math.ceil((target - serverNow()) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [closesAt, active]);
  return left;
}

export function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/* --------------------------- socket ---------------------------- */

export type Handlers = Record<string, (payload: never) => void>;

/**
 * Keeps one socket alive for the lifetime of the component. Handlers are read through a ref
 * so callers can pass fresh closures every render without reconnecting.
 */
export function useSocket(token: string | null, handlers: Handlers): { connected: boolean } {
  const [connected, setConnected] = useState(false);
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (!token) return;
    const socket: Socket = io(API_BASE || undefined, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      randomizationFactor: 0.7,
    });
    socket.on("connect", () => setConnected(true));
    socket.on("disconnect", () => setConnected(false));
    socket.on("connect_error", () => setConnected(false));
    for (const event of ["round:state", "tally", "reveal"]) {
      socket.on(event, (payload: unknown) => (ref.current[event] as ((p: unknown) => void) | undefined)?.(payload));
    }
    return () => {
      socket.removeAllListeners();
      socket.close();
    };
  }, [token]);

  return { connected };
}
