/**
 * GET /api/diagnostics → recent Diagnostic[] (the logger ring buffer) for the
 * TopBar "issues" affordance.
 */
import { Hono } from 'hono';
import type { ServerContext } from '../context.js';

export function diagnosticsRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.get('/diagnostics', (c) => c.json(ctx.logger.recent()));
  return app;
}
