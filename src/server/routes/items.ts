/**
 * POST /api/items — create a new component file from a server-side template
 * (`harness/templates.ts`). 201 {path} · 409 exists · 422 bad name / NO_CREATE /
 * unknown project · 403 outside the allowlist. The path is computed server-side;
 * the web never builds file content.
 */
import { Hono } from 'hono';
import { stat, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { ItemCreateSchema } from '../../shared/schema.js';
import { AppError, isAppError } from '../../shared/errors.js';
import { parseJsonBody } from '../middleware/validate.js';
import { assertWritable } from '../security/allowlist.js';
import { writeAtomic } from '../fileio/atomic.js';
import { planCreate } from '../harness/templates.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import type { ServerContext } from '../context.js';

export function itemsRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.post('/items', async (c) => {
    const body = await parseJsonBody(c, ItemCreateSchema);
    let spec;
    try {
      spec = planCreate(body, ctx.roots);
    } catch (e) {
      if (isAppError(e) && e.code === 'NO_CREATE') {
        ctx.logger.warn(DiagnosticCode.NO_CREATE, e.message, {
          detail: { module: body.module },
        });
      }
      throw e;
    }
    const real = assertWritable(spec.path, ctx.allow);
    const exists = await stat(real).then(
      () => true,
      () => false,
    );
    if (exists)
      throw new AppError('EXISTS', 409, 'A file already exists at this path.', { path: real });
    await mkdir(dirname(real), { recursive: true });
    await writeAtomic(real, spec.content);
    return c.json({ path: real }, 201);
  });
  return app;
}
