/**
 * GET /api/harness → HarnessScan. One scan covers personal + every known
 * project; views are client-side filters. The route stamps `generatedAt`
 * (keeping scan() pure/deterministic).
 */
import { Hono } from 'hono';
import type { HarnessScan } from '../../shared/types.js';
import { scan } from '../harness/scan.js';
import type { ServerContext } from '../context.js';

export function harnessRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.get('/harness', async (c) => {
    const result = await scan({
      roots: ctx.roots,
      logger: ctx.logger,
      countTokens: ctx.countTokens,
    });
    const body: HarnessScan = { ...result, generatedAt: new Date().toISOString() };
    return c.json(body);
  });
  return app;
}
