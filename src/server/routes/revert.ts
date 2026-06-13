/**
 * POST /api/revert {path} → restore the most recent backup → fresh FileDTO.
 */
import { Hono } from 'hono';
import { RevertBodySchema } from '../../shared/schema.js';
import { parseJsonBody } from '../middleware/validate.js';
import { revertFile } from '../fileio/write.js';
import { fileDeps } from './file.js';
import type { ServerContext } from '../context.js';

export function revertRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.post('/revert', async (c) => {
    const { path } = await parseJsonBody(c, RevertBodySchema);
    return c.json(await revertFile(path, fileDeps(ctx)));
  });
  return app;
}
