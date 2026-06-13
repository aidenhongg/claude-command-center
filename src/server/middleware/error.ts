/**
 * The only place errors become HTTP (IMPLEMENT §15). Registered via `app.onError`.
 * `AppError` maps to its status + `ErrorEnvelope`; anything else is a 500 with a
 * generic message (never leaks a stack to the client). A raw `Response` is
 * returned to set arbitrary status codes without Hono's literal-status typing.
 */
import type { Context } from 'hono';
import type { ErrorEnvelope } from '../../shared/types.js';
import { isAppError } from '../../shared/errors.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import type { ServerContext } from '../context.js';

export function errorHandler(ctx: ServerContext) {
  return (err: Error, _c: Context): Response => {
    if (isAppError(err)) {
      if (err.status >= 500) ctx.logger.error(DiagnosticCode.INTERNAL, err.message);
      const envelope: ErrorEnvelope = {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      };
      return json(envelope, err.status);
    }
    ctx.logger.error(DiagnosticCode.INTERNAL, `unhandled error: ${err.message}`);
    const envelope: ErrorEnvelope = { error: { code: 'INTERNAL', message: 'Internal error.' } };
    return json(envelope, 500);
  };
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}
