/**
 * Compose the Hono app from a ServerContext (IMPLEMENT §7). Error handling is
 * centralized via onError; /api/* is gated by the auth middleware; the built SPA
 * is served statically (ungated). Closes over `ctx` (and the watch bus for SSE)
 * so tests can drive it with `app.request()` against a fixtures-backed context.
 */
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { fileURLToPath } from 'node:url';
import type { ServerContext } from './context.js';
import { AppError } from '../shared/errors.js';
import { MAX_REQUEST_BYTES } from '../shared/constants.js';
import { VERSION } from './version.js';
import { makeBus, type WatchBus } from './watch.js';
import { errorHandler } from './middleware/error.js';
import { auth } from './middleware/auth.js';
import { harnessRoutes } from './routes/harness.js';
import { fileRoutes } from './routes/file.js';
import { revertRoutes } from './routes/revert.js';
import { revealRoutes } from './routes/reveal.js';
import { itemsRoutes } from './routes/items.js';
import { projectsRoutes } from './routes/projects.js';
import { toggleRoutes } from './routes/toggle.js';
import { eventsRoutes } from './routes/events.js';
import { tokensRoutes } from './routes/tokens.js';
import { diagnosticsRoutes } from './routes/diagnostics.js';
import { staticRoutes } from './routes/static.js';

export function createServer(ctx: ServerContext, bus: WatchBus = makeBus()): Hono {
  const app = new Hono();
  app.onError(errorHandler(ctx));

  // Unauthenticated liveness probe for single-instance reuse (D3). Registered on
  // the OUTER app before the token-gated /api mount, so a relaunch can detect a
  // running CommandHub without the session token. Serves loopback only (the
  // server binds 127.0.0.1) and exposes nothing sensitive.
  app.get('/api/health', (c) => c.json({ app: 'commandhub', version: VERSION }));

  const api = new Hono();
  api.onError(errorHandler(ctx));
  api.use('*', auth(ctx));
  // Cap inbound bodies AFTER auth (unauthorized requests are rejected first,
  // cheaply): a token-holder must not be able to OOM/CPU-spike the server with a
  // pathological body before it is buffered + tokenized — the ingress mirror of
  // MAX_FETCH_BYTES on the outbound docs fetch (§11.1).
  api.use(
    '*',
    bodyLimit({
      maxSize: MAX_REQUEST_BYTES,
      onError: () => {
        throw new AppError('PAYLOAD_TOO_LARGE', 413, 'Request body too large.');
      },
    }),
  );
  api.route('/', harnessRoutes(ctx));
  api.route('/', fileRoutes(ctx));
  api.route('/', revertRoutes(ctx));
  api.route('/', revealRoutes(ctx));
  api.route('/', itemsRoutes(ctx));
  api.route('/', projectsRoutes(ctx));
  api.route('/', toggleRoutes(ctx));
  api.route('/', eventsRoutes(bus));
  api.route('/', tokensRoutes(ctx));
  api.route('/', diagnosticsRoutes(ctx));
  app.route('/api', api);

  const distWebDir = fileURLToPath(new URL('../web', import.meta.url));
  app.route('/', staticRoutes(distWebDir));

  return app;
}

export type { ServerContext } from './context.js';
