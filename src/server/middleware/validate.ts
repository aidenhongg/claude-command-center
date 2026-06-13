/**
 * Boundary validation helpers (IMPLEMENT §7.2 / §11.1). Routes call these to
 * Zod-parse the query/body; a failure throws AppError(422) with the flattened
 * issues, which `error.ts` turns into an ErrorEnvelope.
 */
import type { Context } from 'hono';
import type { ZodType } from 'zod';
import { AppError } from '../../shared/errors.js';

export function parseQuery<T>(c: Context, schema: ZodType<T>): T {
  const result = schema.safeParse(c.req.query());
  if (!result.success) {
    throw new AppError(
      'VALIDATION_ERROR',
      422,
      'Invalid query parameters.',
      result.error.flatten(),
    );
  }
  return result.data;
}

export async function parseJsonBody<T>(c: Context, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new AppError('VALIDATION_ERROR', 422, 'Invalid JSON body.');
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new AppError('VALIDATION_ERROR', 422, 'Invalid request body.', result.error.flatten());
  }
  return result.data;
}
