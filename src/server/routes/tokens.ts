/**
 * POST /api/tokens {text} → {tokens}. Keeps the tokenizer server-side so the web
 * bundle stays small and live editor counts match list-view counts.
 */
import { Hono } from 'hono';
import { TokensBodySchema } from '../../shared/schema.js';
import { parseJsonBody } from '../middleware/validate.js';
import type { ServerContext } from '../context.js';

export function tokensRoutes(ctx: ServerContext): Hono {
  const app = new Hono();
  app.post('/tokens', async (c) => {
    const { text } = await parseJsonBody(c, TokensBodySchema);
    return c.json({ tokens: ctx.countTokens(text) });
  });
  return app;
}
