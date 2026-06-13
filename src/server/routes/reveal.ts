/**
 * POST /api/reveal {path} → open the OS file manager at that path (SPEC §8).
 * Read-allowlisted (revealing a read-only item is fine), 404 if the file is
 * gone, 500 + a REVEAL_FAILED warn diagnostic if the launcher fails to spawn.
 * The reveal impl is injectable so tests stay headless.
 */
import { Hono } from 'hono';
import { stat } from 'node:fs/promises';
import { RevealSchema } from '../../shared/schema.js';
import { AppError } from '../../shared/errors.js';
import { parseJsonBody } from '../middleware/validate.js';
import { assertReadable } from '../security/allowlist.js';
import { revealInFileManager } from '../os/reveal.js';
import { DiagnosticCode } from '../diagnostics/diagnostic.js';
import type { ServerContext } from '../context.js';

export type RevealFn = (path: string) => Promise<void>;

export function revealRoutes(ctx: ServerContext, reveal: RevealFn = revealInFileManager): Hono {
  const app = new Hono();

  app.post('/reveal', async (c) => {
    const { path } = await parseJsonBody(c, RevealSchema);
    const real = assertReadable(path, ctx.allow);
    try {
      await stat(real);
    } catch {
      throw new AppError('NOT_FOUND', 404, 'File does not exist.');
    }
    try {
      await reveal(real);
    } catch (e) {
      ctx.logger.warn(
        DiagnosticCode.REVEAL_FAILED,
        `could not open the file manager: ${(e as Error).message}`,
        { path: real },
      );
      throw new AppError('REVEAL_FAILED', 500, 'Could not open the file manager.');
    }
    return c.json({ ok: true });
  });

  return app;
}
