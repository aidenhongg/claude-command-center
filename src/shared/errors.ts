/**
 * The single application error type. Subsystems throw `AppError`; the HTTP
 * boundary (`middleware/error.ts`) is the only place it is translated to a
 * status code + `ErrorEnvelope` (IMPLEMENT §15). No Node APIs, so it is safe in
 * any tier.
 */
export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}
