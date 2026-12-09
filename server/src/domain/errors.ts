export type ErrorCode =
  | "VALIDATION"
  | "INVALID_JOIN_CODE"
  | "REGISTRATION_CLOSED"
  | "TURNSTILE_FAILED"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "ROUND_NOT_OPEN"
  | "NOT_FOUND"
  | "ALREADY_VOTED"
  | "ID_TAKEN"
  | "CONFLICT"
  | "INVALID_TRANSITION"
  | "RATE_LIMITED"
  | "INTERNAL";

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "AppError";
  }
}

/** Thrown by repositories when a unique constraint is violated. */
export class UniqueViolation extends Error {
  constructor(public readonly constraint: string) {
    super(`unique violation: ${constraint}`);
    this.name = "UniqueViolation";
  }
}

export const E = {
  validation: (m = "Input tidak sah") => new AppError("VALIDATION", 400, m),
  invalidJoinCode: () => new AppError("INVALID_JOIN_CODE", 400, "Kod sertai tidak sah"),
  registrationClosed: () =>
    new AppError("REGISTRATION_CLOSED", 403, "Pendaftaran belum dibuka atau sudah ditutup"),
  turnstile: () => new AppError("TURNSTILE_FAILED", 400, "Pengesahan keselamatan gagal. Cuba lagi."),
  unauthorized: (m = "Sila log masuk") => new AppError("UNAUTHORIZED", 401, m),
  forbidden: (m = "Akses ditolak") => new AppError("FORBIDDEN", 403, m),
  roundNotOpen: () => new AppError("ROUND_NOT_OPEN", 403, "Undian tidak dibuka atau sudah ditutup"),
  notFound: (m = "Tidak dijumpai") => new AppError("NOT_FOUND", 404, m),
  alreadyVoted: () => new AppError("ALREADY_VOTED", 409, "Anda sudah mengundi"),
  idTaken: () =>
    new AppError("ID_TAKEN", 409, "ID ini telah didaftarkan dengan nama lain. Semak nama anda."),
  conflict: (m = "Konflik data") => new AppError("CONFLICT", 409, m),
  invalidTransition: (m = "Tindakan tidak dibenarkan pada status semasa") =>
    new AppError("INVALID_TRANSITION", 409, m),
  rateLimited: () => new AppError("RATE_LIMITED", 429, "Terlalu banyak permintaan. Cuba sebentar lagi."),
  internal: (m = "Ralat dalaman pelayan") => new AppError("INTERNAL", 500, m),
};
