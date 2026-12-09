/** localStorage wrapper that never throws (private mode, blocked storage, etc.). */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: the session lives only in memory */
  }
}

const memory: Record<string, string | null> = {};
const get = (k: string) => read(k) ?? memory[k] ?? null;
const set = (k: string, v: string | null) => {
  memory[k] = v;
  write(k, v);
};

export const voterToken = {
  get: () => get("av_voter"),
  set: (t: string) => set("av_voter", t),
  clear: () => set("av_voter", null),
};

export const staffToken = {
  get: () => get("av_staff"),
  set: (t: string) => set("av_staff", t),
  clear: () => set("av_staff", null),
};

export interface Profile {
  fullName: string;
  studentId: string;
  faculty: string;
}

export const profile = {
  get(): Profile {
    try {
      const raw = get("av_profile");
      if (raw) return { fullName: "", studentId: "", faculty: "", ...(JSON.parse(raw) as Partial<Profile>) };
    } catch {
      /* ignore */
    }
    return { fullName: "", studentId: "", faculty: "" };
  },
  set: (p: Profile) => set("av_profile", JSON.stringify(p)),
};

export function tokenRole(token: string | null): "voter" | "mod" | "admin" | null {
  if (!token) return null;
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as {
      role?: string;
      exp?: number;
    };
    if (payload.exp && payload.exp * 1000 < Date.now()) return null;
    return payload.role === "voter" || payload.role === "mod" || payload.role === "admin" ? payload.role : null;
  } catch {
    return null;
  }
}
